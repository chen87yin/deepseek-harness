import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import yaml, { Type } from 'js-yaml'
import { describe, expect, it } from 'vitest'

interface ProfileRow {
  readonly id?: string
  readonly name?: string
  readonly disabled?: boolean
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

describe('enterprise profile patch', () => {
  it('disables the upstream brand and mounts the downstream enterprise brand', () => {
    const schema = yaml.DEFAULT_SCHEMA.extend([
      new Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: value => value }),
    ])
    const patch = rows(yaml.load(
      readFileSync(join(import.meta.dirname, '..', 'cordis.patch.yml'), 'utf8'),
      { schema },
    ))
    expect(patch).toContainEqual(expect.objectContaining({ id: 'ui-brand-official', disabled: true }))
    const inserted = patch.flatMap(row => row.insert ?? [])
    expect(inserted).toContainEqual(expect.objectContaining({
      id: 'enterprise-brand',
      name: '@deepseek-ai/dsh-enterprise-brand',
    }))
    expect(inserted).toContainEqual(expect.objectContaining({
      id: 'enterprise-media-ui',
      name: '@deepseek-ai/dsh-enterprise-media-ui',
    }))
    expect(inserted).toContainEqual(expect.objectContaining({
      id: 'enterprise-model-startup',
      name: '@deepseek-ai/dsh-enterprise-model-startup',
    }))
  })

  it('declares the downstream package as a bundle dependency', () => {
    const manifest: unknown = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8'))
    expect(manifest).toMatchObject({
      dependencies: {
        '@deepseek-ai/dsh-enterprise-brand': 'workspace:*',
        '@deepseek-ai/dsh-enterprise-media-ui': 'workspace:*',
        '@deepseek-ai/dsh-enterprise-model-startup': 'workspace:*',
      },
    })
  })
})
