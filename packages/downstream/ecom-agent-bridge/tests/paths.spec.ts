import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { containedPath } from '../src/paths.ts'

const roots: string[] = []

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-bridge-paths-'))
  roots.push(root)
  return root
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('containedPath', () => {
  it('returns the canonical path inside its configured root', async () => {
    const root = await tempRoot()
    const child = join(root, 'child')
    await mkdir(child)

    await expect(containedPath(root, child, 'directory')).resolves.toBe(await realpath(child))
  })

  it('rejects another root, relative paths, missing paths, and wrong file kinds', async () => {
    const root = await tempRoot()
    const other = await tempRoot()
    const file = join(root, 'file.txt')
    await writeFile(file, 'content')

    await expect(containedPath(root, other, 'directory')).rejects.toMatchObject({
      name: 'BridgePathError',
      code: 'BRIDGE_PATH_INVALID',
    })
    await expect(containedPath(root, 'child', 'directory')).rejects.toMatchObject({
      code: 'BRIDGE_PATH_INVALID',
    })
    await expect(containedPath(root, join(root, 'missing'), 'directory')).rejects.toMatchObject({
      code: 'BRIDGE_PATH_INVALID',
    })
    await expect(containedPath(root, file, 'directory')).rejects.toMatchObject({
      code: 'BRIDGE_PATH_INVALID',
    })
    await expect(containedPath(root, root, 'file')).rejects.toMatchObject({
      code: 'BRIDGE_PATH_INVALID',
    })
  })

  it('rejects a link whose canonical target is outside the root', async () => {
    const root = await tempRoot()
    const outside = await tempRoot()
    const link = join(root, 'escaped')
    await symlink(outside, link, process.platform === 'win32' ? 'junction' : 'dir')

    await expect(containedPath(root, link, 'directory')).rejects.toMatchObject({
      code: 'BRIDGE_PATH_INVALID',
    })
  })
})
