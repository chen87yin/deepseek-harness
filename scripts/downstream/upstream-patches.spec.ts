import { describe, expect, it } from 'vitest'
import {
  checkCoverage, matchesPath, parseManifest, type UpstreamPatchManifest,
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
})
