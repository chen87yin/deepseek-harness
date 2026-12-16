import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  collectArtifacts,
  validateWorkspaceInputs,
} from '../src/artifacts.ts'

const roots: string[] = []

async function workspaceFixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-bridge-artifacts-'))
  roots.push(root)
  await mkdir(join(root, 'modules'), { recursive: true })
  await mkdir(join(root, 'output'), { recursive: true })
  await writeFile(join(root, 'input.json'), '{}')
  await writeFile(join(root, 'parameters.json'), '{}')
  await writeFile(join(root, 'modules', 'module-1.json'), '{}')
  await writeFile(join(root, 'output', 'report.html'), '<h1>Report</h1>')
  await writeFile(join(root, 'output', 'data.md'), '# Data\n')
  await writeFile(join(root, 'output', 'data.json'), '{"rows":[]}')
  return root
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('report artifacts', () => {
  it('validates the required workspace inputs', async () => {
    const workspace = await workspaceFixture()
    await expect(validateWorkspaceInputs(workspace)).resolves.toBeUndefined()
  })

  it('rejects incomplete workspace inputs as INVALID_WORKSPACE', async () => {
    const workspace = await workspaceFixture()
    await rm(join(workspace, 'parameters.json'))

    await expect(validateWorkspaceInputs(workspace)).rejects.toMatchObject({
      code: 'INVALID_WORKSPACE',
    })
  })

  it('returns the fixed artifact order with sizes and SHA-256 digests', async () => {
    const workspace = await workspaceFixture()

    await expect(collectArtifacts(workspace)).resolves.toEqual([
      {
        type: 'HTML',
        path: 'output/report.html',
        contentType: 'text/html',
        sizeBytes: 15,
        sha256: sha256('<h1>Report</h1>'),
      },
      {
        type: 'MARKDOWN',
        path: 'output/data.md',
        contentType: 'text/markdown',
        sizeBytes: 7,
        sha256: sha256('# Data\n'),
      },
      {
        type: 'JSON',
        path: 'output/data.json',
        contentType: 'application/json',
        sizeBytes: 11,
        sha256: sha256('{"rows":[]}'),
      },
    ])
  })

  it('rejects missing files and an output directory redirected outside the workspace', async () => {
    const missing = await workspaceFixture()
    await rm(join(missing, 'output', 'data.md'))
    await expect(collectArtifacts(missing)).rejects.toMatchObject({
      code: 'REPORT_GENERATION_FAILED',
    })

    const escaped = await workspaceFixture()
    const outside = await mkdtemp(join(tmpdir(), 'dsh-bridge-output-outside-'))
    roots.push(outside)
    await writeFile(join(outside, 'report.html'), '<h1>Outside</h1>')
    await writeFile(join(outside, 'data.md'), '# Outside\n')
    await writeFile(join(outside, 'data.json'), '{}')
    await rm(join(escaped, 'output'), { recursive: true })
    await symlink(outside, join(escaped, 'output'), process.platform === 'win32' ? 'junction' : 'dir')

    await expect(collectArtifacts(escaped)).rejects.toMatchObject({
      code: 'REPORT_GENERATION_FAILED',
    })
  })
})
