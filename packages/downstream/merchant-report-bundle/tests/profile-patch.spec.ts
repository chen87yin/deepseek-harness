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

describe('merchant report bundle', () => {
  it('mounts the Host and Client plugins and registers the Host Remote package', () => {
    const schema = yaml.DEFAULT_SCHEMA.extend([
      new Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: (value: unknown) => String(value) }),
    ])
    const patch = rows(yaml.load(
      readFileSync(join(import.meta.dirname, '..', 'cordis.patch.yml'), 'utf8'),
      { schema },
    ))
    expect(patch).toContainEqual(expect.objectContaining({
      id: 'typert-loader',
      config: {
        packages: [
          '@deepseek-ai/dsh-file-reference',
          '@deepseek-ai/dsh-enterprise-account',
          '@deepseek-ai/dsh-merchant-report',
        ],
      },
    }))
    const inserted = patch.flatMap(row => row.insert ?? [])
    expect(inserted).toContainEqual(expect.objectContaining({
      id: 'merchant-report',
      name: '@deepseek-ai/dsh-merchant-report',
      config: {
        apiBaseUrl: 'process.env.DSH_MERCHANT_REPORT_API_BASE',
        artifactOrigins: "process.env.DSH_MERCHANT_REPORT_ARTIFACT_ORIGINS?.split(',').map(origin => origin.trim()).filter(origin => origin !== '') ?? []",
      },
    }))
    expect(inserted).toContainEqual(expect.objectContaining({
      id: 'merchant-report-ui',
      name: '@deepseek-ai/dsh-merchant-report-ui',
    }))
    const bridge = inserted.find(row => row.id === 'ecom-agent-bridge')
    expect(bridge).toMatchObject({
      name: '@deepseek-ai/dsh-ecom-agent-bridge',
      disabled: "process.platform !== 'win32'",
    })
    expect(Object.keys(bridge?.config ?? {})).toEqual([
      'chromeExecutablePath',
      'chromeStartupTimeoutMs',
      'chromeExitTimeoutMs',
      'templateRoot',
      'templateMarkerPath',
      'profileRoot',
      'workspaceRoot',
      'extensionId',
      'loginSkillName',
    ])
    expect(JSON.stringify(bridge?.config)).toContain('DSH_ECOM_AGENT_BRIDGE_TEMPLATE_ROOT')
    expect(JSON.stringify(bridge?.config)).toContain('process.env.LOCALAPPDATA')
  })

  it('declares every mounted plugin as a bundle dependency', () => {
    const manifest: unknown = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8'))
    expect(manifest).toMatchObject({
      dsh: { bundle: { patch: './cordis.patch.yml' } },
      dependencies: {
        '@deepseek-ai/dsh-ecom-agent-bridge': 'workspace:*',
        '@deepseek-ai/dsh-enterprise-account': 'workspace:*',
        '@deepseek-ai/dsh-file-reference': 'workspace:*',
        '@deepseek-ai/dsh-merchant-report': 'workspace:*',
        '@deepseek-ai/dsh-merchant-report-ui': 'workspace:*',
      },
    })
  })
})
