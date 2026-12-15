import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach } from 'vitest'
import { describe, expect, it } from 'vitest'
import {
  checkCoverage,
  checkPatchFreshness,
  matchesPath,
  parseManifest,
  renderPatches,
  type UpstreamPatchManifest,
} from './upstream-patches.ts'

function manifest(include: readonly string[], generated: readonly string[] = []): UpstreamPatchManifest {
  return {
    schemaVersion: 1,
    baseline: 'abcdef0',
    tooling: [],
    generated,
    patches: [{
      id: '01-one',
      file: 'patches/01-one.patch',
      title: 'One',
      concern: 'One concern',
      owner: 'owner',
      reason: 'reason',
      replaces: 'none',
      verify: 'pnpm test',
      include,
      exclude: [],
    }],
  }
}

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function git(root: string, args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
}

function gitFixture(): { root: string; manifest: UpstreamPatchManifest } {
  const root = mkdtempSync(join(tmpdir(), 'dsh-upstream-patches-'))
  roots.push(root)
  git(root, ['init'])
  git(root, ['config', 'user.email', 'patches@example.test'])
  git(root, ['config', 'user.name', 'Patch Test'])
  mkdirSync(join(root, 'apps'), { recursive: true })
  writeFileSync(join(root, 'apps', 'tracked.txt'), 'before\n')
  git(root, ['add', 'apps/tracked.txt'])
  git(root, ['commit', '-m', 'baseline'])
  git(root, ['tag', 'custom-test-base'])
  return {
    root,
    manifest: {
      ...manifest(['apps/**']),
      baseline: 'custom-test-base',
    },
  }
}

describe('upstream patch manifest', () => {
  it('matches exact files and recursive directory ownership', () => {
    expect(matchesPath('apps/a.ts', 'apps/a.ts')).toBe(true)
    expect(matchesPath('apps/**', 'apps/nested/b.ts')).toBe(true)
    expect(matchesPath('apps/**', 'other/a.ts')).toBe(false)
  })

  it('rejects an unassigned upstream file', () => {
    expect(checkCoverage(['apps/unowned.ts'], manifest(['apps/owned.ts']))).toEqual([{
      path: 'apps/unowned.ts',
      reason: 'unassigned',
      patchIds: [],
    }])
  })

  it('rejects one file claimed by two patches', () => {
    const value = manifest(['apps/owned.ts'])
    const duplicate: UpstreamPatchManifest = {
      ...value,
      patches: [...value.patches, { ...value.patches[0]!, id: '02-two', file: 'patches/02-two.patch' }],
    }
    expect(checkCoverage(['apps/owned.ts'], duplicate)).toEqual([{
      path: 'apps/owned.ts',
      reason: 'multiple patches',
      patchIds: ['01-one', '02-two'],
    }])
  })

  it('skips downstream-owned and generated files', () => {
    expect(checkCoverage([
      'packages/downstream/example/index.ts',
      'upstream-patches/patches/01.patch',
      'scripts/downstream/tool.ts',
      'docs/generated.md',
    ], manifest(['apps/**'], ['docs/generated.md']))).toEqual([])
  })

  it('rejects non-canonical patch order', () => {
    expect(() => parseManifest({
      schemaVersion: 1,
      baseline: 'abcdef0',
      generated: [],
      patches: [{
        id: '02-two',
        file: 'patches/02.patch',
        title: 'Two',
        concern: 'two',
        owner: 'owner',
        reason: 'reason',
        replaces: 'none',
        verify: 'pnpm test',
        include: ['apps/**'],
        exclude: [],
      }, {
        id: '01-one',
        file: 'patches/01.patch',
        title: 'One',
        concern: 'one',
        owner: 'owner',
        reason: 'reason',
        replaces: 'none',
        verify: 'pnpm test',
        include: ['packages/**'],
        exclude: [],
      }],
    })).toThrow('ordered by id')
  })

  it('detects a stored patch that no longer matches the current upstream diff', () => {
    const fixture = gitFixture()
    writeFileSync(join(fixture.root, 'apps', 'tracked.txt'), 'after\n')
    writeFileSync(join(fixture.root, 'apps', 'new.txt'), 'new\n')

    const rendered = renderPatches(fixture.root, fixture.manifest)
    mkdirSync(join(fixture.root, 'upstream-patches', 'patches'), { recursive: true })
    writeFileSync(join(fixture.root, 'upstream-patches', rendered[0]!.entry.file), rendered[0]!.bytes)

    expect(git(fixture.root, ['diff', '--cached', '--name-only'])).toBe('')
    expect(rendered[0]!.bytes.toString()).toContain('diff --git a/apps/new.txt b/apps/new.txt')
    expect(checkPatchFreshness(fixture.root, fixture.manifest)).toEqual([])

    writeFileSync(join(fixture.root, 'apps', 'new.txt'), 'changed again\n')
    expect(checkPatchFreshness(fixture.root, fixture.manifest)).toEqual([{
      file: 'patches/01-one.patch',
      reason: 'stale',
    }])
  })
})
