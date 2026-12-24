import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { planConnectorSync, syncConnectorProfiles } from '../src/index.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

function manifest(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>
}

describe('paired profile connector sync', () => {
  it('plans an exact registry install for an enabled connector owned by the paired profile', () => {
    const plan = planConnectorSync(
      'web',
      manifest({}),
      manifest({
        dependencies: { '@deepseek-ai/dsh-dingtalk': '0.3.0-rc.4' },
        dsh: { profile: { bundles: ['@deepseek-ai/dsh-dingtalk'] } },
      }),
      join(tmpdir(), 'home', 'profiles', 'desktop'),
    )

    expect(plan).toEqual({
      installs: [{
        name: '@deepseek-ai/dsh-dingtalk',
        spec: '@deepseek-ai/dsh-dingtalk@0.3.0-rc.4',
      }],
      enable: [],
    })
  })

  it('enables a connector that is already installed in the current profile', () => {
    const plan = planConnectorSync(
      'web',
      manifest({ dependencies: { '@deepseek-ai/dsh-dingtalk': '0.3.0-rc.4' } }),
      manifest({
        dependencies: { '@deepseek-ai/dsh-dingtalk': '0.3.0-rc.4' },
        dsh: { profile: { bundles: ['@deepseek-ai/dsh-dingtalk'] } },
      }),
      join(tmpdir(), 'home', 'profiles', 'desktop'),
    )

    expect(plan).toEqual({
      installs: [],
      enable: ['@deepseek-ai/dsh-dingtalk'],
    })
  })

  it('ignores connectors that are installed but disabled in the paired profile', () => {
    const plan = planConnectorSync(
      'desktop',
      manifest({}),
      manifest({ dependencies: { '@deepseek-ai/dsh-dingtalk': '0.3.0-rc.4' } }),
      join(tmpdir(), 'home', 'profiles', 'web'),
    )

    expect(plan).toEqual({ installs: [], enable: [] })
  })

  it('resolves a development link against the paired profile directory', () => {
    const siblingDir = join(tmpdir(), 'home', 'profiles', 'desktop')
    const plan = planConnectorSync(
      'web',
      manifest({}),
      manifest({
        dependencies: { '@deepseek-ai/dsh-dingtalk': 'link:../../packages/connector/dingtalk' },
        dsh: { profile: { bundles: ['@deepseek-ai/dsh-dingtalk'] } },
      }),
      siblingDir,
    )

    expect(plan.installs).toEqual([{
      name: '@deepseek-ai/dsh-dingtalk',
      spec: `link:${resolve(siblingDir, '../../packages/connector/dingtalk')}`,
    }])
  })

  it('does not pair profiles outside Web and Desktop', () => {
    const plan = planConnectorSync(
      'headless',
      manifest({}),
      manifest({
        dependencies: { '@deepseek-ai/dsh-dingtalk': '0.3.0-rc.4' },
        dsh: { profile: { bundles: ['@deepseek-ai/dsh-dingtalk'] } },
      }),
      join(tmpdir(), 'home', 'profiles', 'desktop'),
    )

    expect(plan).toEqual({ installs: [], enable: [] })
  })

  it('writes an enabled connector into a paired profile without running pnpm', async () => {
    const home = await mkdtemp(join(tmpdir(), 'dsh-profile-connector-sync-'))
    roots.push(home)
    const desktop = join(home, 'profiles', 'desktop')
    const web = join(home, 'profiles', 'web')
    await mkdir(desktop, { recursive: true })
    await mkdir(web, { recursive: true })
    await writeFile(join(desktop, 'package.json'), JSON.stringify({
      name: 'dsh-profile-desktop',
      dependencies: { '@deepseek-ai/dsh-dingtalk': '0.3.0-rc.4' },
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-dingtalk'] } },
    }))
    await writeFile(join(web, 'package.json'), JSON.stringify({
      name: 'dsh-profile-web',
      dependencies: { '@deepseek-ai/dsh-dingtalk': '0.3.0-rc.4' },
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
    }))

    const result = await syncConnectorProfiles({
      home,
      profile: 'web',
      profileDir: web,
      installAnchor: join(home, 'runtime', 'package.json'),
      cwd: home,
    })

    expect(result).toEqual({ changed: true, installed: [] })
    expect(JSON.parse(await readFile(join(web, 'package.json'), 'utf8'))).toMatchObject({
      dsh: {
        profile: {
          bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-dingtalk'],
        },
      },
    })
  })
})
