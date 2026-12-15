import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { verifyDownstreamBoundary, verifyObsoleteMediaApis } from './verify-downstream-boundary.ts'

const roots: string[] = []

async function fixture(packages: Readonly<Record<string, string>>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-downstream-boundary-'))
  roots.push(root)
  for (const [directory, name] of Object.entries(packages)) {
    const packageDirectory = join(root, directory)
    await mkdir(packageDirectory, { recursive: true })
    await writeFile(join(packageDirectory, 'package.json'), `${JSON.stringify({ name })}\n`)
  }
  return root
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('downstream package boundary', () => {
  it('rejects any new package under an upstream group', async () => {
    const root = await fixture({
      'packages/client/unrelated-feature': '@deepseek-ai/dsh-unrelated-feature',
    })

    await expect(verifyDownstreamBoundary(root, { baselinePackagePaths: new Set() })).resolves.toEqual([{
      packageName: '@deepseek-ai/dsh-unrelated-feature',
      path: 'packages/client/unrelated-feature',
      reason: 'new packages must live under packages/downstream unless the recorded official baseline already contains them',
    }])
  })

  it('accepts a package that already exists in the official baseline', async () => {
    const root = await fixture({
      'packages/client/official': '@deepseek-ai/dsh-client-official',
    })

    await expect(verifyDownstreamBoundary(root, {
      baselinePackagePaths: new Set(['packages/client/official/package.json']),
    })).resolves.toEqual([])
  })

  it('accepts any package name under packages/downstream', async () => {
    const root = await fixture({
      'packages/downstream/new-feature': '@deepseek-ai/dsh-new-feature',
      'packages/client/official': '@deepseek-ai/dsh-client-official',
    })

    await expect(verifyDownstreamBoundary(root, {
      baselinePackagePaths: new Set(['packages/client/official/package.json']),
    })).resolves.toEqual([])
  })

  it('rejects fork-added media transport APIs outside the downstream package', async () => {
    const root = await fixture({})
    await mkdir(join(root, 'packages/api/session-controller/src'), { recursive: true })
    await writeFile(
      join(root, 'packages/api/session-controller/src/index.ts'),
      'const endpoint = "session/fileAttachment"\n',
    )

    await expect(verifyObsoleteMediaApis(root)).resolves.toEqual([{
      path: 'packages/api/session-controller/src/index.ts',
      marker: 'session/fileAttachment',
    }])
  })
})
