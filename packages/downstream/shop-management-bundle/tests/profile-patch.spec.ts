import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import yaml, { Type } from 'js-yaml'
import { describe, expect, it } from 'vitest'

interface ProfileRow {
  readonly id?: string
  readonly name?: string
  readonly disabled?: unknown
  readonly config?: Record<string, unknown>
  readonly insert?: readonly ProfileRow[]
}

function rows(value: unknown): ProfileRow[] {
  if (!Array.isArray(value)) throw new Error('profile patch is not an array')
  return value.map((entry) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new Error('profile row is not an object')
    }
    return entry as ProfileRow
  })
}

describe('shop management bundle', () => {
  it('mounts the shop Host package and Settings UI through one bundle', () => {
    const schema = yaml.DEFAULT_SCHEMA.extend([
      new Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: (value: unknown) => String(value) }),
    ])
    const patch = rows(yaml.load(
      readFileSync(join(import.meta.dirname, '..', 'cordis.patch.yml'), 'utf8'),
      { schema },
    ))
    expect(patch.find(row => row.id === 'typert-loader')).toBeUndefined()
    expect(patch.find(row => row.id === 'storage-domain')?.config).toMatchObject({
      backend: 'json',
      routes: { shop_management: 'sqlite' },
    })
    const inserted = patch.flatMap(row => row.insert ?? [])
    expect(inserted).toContainEqual(expect.objectContaining({
      id: 'storage-sqlite',
      name: '@deepseek-ai/dsh-storage-sqlite',
      config: { path: "dshHomePath('storages', 'shop-management.sqlite')" },
    }))
    expect(inserted).toContainEqual(expect.objectContaining({
      id: 'shop-management',
      name: '@deepseek-ai/dsh-shop-management',
      config: {
        loginSkillName: "process.env.DSH_SHOP_MANAGEMENT_LOGIN_SKILL ?? 'platform-login'",
      },
    }))
    expect(inserted).toContainEqual(expect.objectContaining({
      id: 'platform-login',
      name: '@deepseek-ai/dsh-platform-login',
    }))
    expect(inserted).toContainEqual(expect.objectContaining({
      id: 'shop-management-ui',
      name: '@deepseek-ai/dsh-shop-management-ui',
    }))
  })

  it('declares the shop packages and the SQLite backend as bundle dependencies', () => {
    const manifest: unknown = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8'))
    expect(manifest).toMatchObject({
      dsh: { bundle: { patch: './cordis.patch.yml' } },
      dependencies: {
        '@deepseek-ai/dsh-platform-login': 'workspace:*',
        '@deepseek-ai/dsh-shop-management': 'workspace:*',
        '@deepseek-ai/dsh-shop-management-ui': 'workspace:*',
        '@deepseek-ai/dsh-storage-sqlite': 'workspace:*',
      },
    })
  })
})
