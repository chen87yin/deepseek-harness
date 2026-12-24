/** Application-owned profiles share the named profile launch lifecycle. */
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { resolveStoredEnterpriseAccountScope } from '@deepseek-ai/dsh-enterprise-auth-bundle'
import { syncConnectorProfiles } from '@deepseek-ai/dsh-profile-connector-sync'
import { createLaunchEnvironmentSnapshot } from '@deepseek-ai/dsh-launch-environment'
import {
  boot, composeEntries, createRuntimeResolution, getDshRuntimeVersion, loadProfileDirectory,
  PluginPackages, type Profile,
} from '@deepseek-ai/dsh-app-boot'
import { installProxyFromEnvironment } from '@deepseek-ai/dsh-http-proxy'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runProfile, userAgentProfile } from '../src/profile-boot.ts'

vi.mock('@deepseek-ai/dsh-app-boot', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@deepseek-ai/dsh-app-boot')>()
  return {
    ...actual,
    boot: vi.fn(),
    createRuntimeResolution: vi.fn(actual.createRuntimeResolution),
    installFailLoud: vi.fn(),
    loadProfileDirectory: vi.fn(actual.loadProfileDirectory),
  }
})
vi.mock('@deepseek-ai/dsh-http-proxy', () => ({ installProxyFromEnvironment: vi.fn() }))
vi.mock('@deepseek-ai/dsh-enterprise-auth-bundle', () => ({
  resolveStoredEnterpriseAccountScope: vi.fn(),
}))
vi.mock('@deepseek-ai/dsh-profile-connector-sync', () => ({
  syncConnectorProfiles: vi.fn(),
}))

const homes: string[] = []
// runProfile writes the suffix into process.env; stubbing first lets afterEach restore it.
beforeEach(() => {
  vi.stubEnv('DSH_USER_AGENT_SUFFIX', undefined)
  vi.mocked(syncConnectorProfiles).mockResolvedValue({ changed: false, installed: [] })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.resetAllMocks()
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true })
})

describe('runProfile with an application-owned profile', () => {
  it.each(
    ['composition', 'boot', 'watch', 'cleanup', 'tree-cleanup', 'both-cleanups'] as const,
  )('releases startup resources after a %s failure', async (stage) => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-profile-startup-failure-'))
    homes.push(home)
    mkdirSync(join(home, 'runtime'))
    writeFileSync(join(home, 'runtime/package.json'), '{"name":"test-runtime","version":"1.0.0"}')
    writeFileSync(join(home, 'package.json'), '{"name":"test-bundle","version":"1.0.0"}')
    vi.stubEnv('DSH_HOME', home)
    vi.spyOn(process, 'on').mockReturnValue(process)
    const ctx = new Context()
    ctx.provide('loader', { create: vi.fn() })
    ctx.provide('hmr', {})
    const dispose = vi.spyOn(ctx.fiber, 'dispose')
    const failure = new Error('startup failed')
    const cleanupFailure = new Error('proxy cleanup failed')
    const treeCleanupFailure = new Error('tree cleanup failed')
    if (stage === 'tree-cleanup' || stage === 'both-cleanups') dispose.mockRejectedValueOnce(treeCleanupFailure)
    const disposeProxy = vi.fn().mockImplementation(() => stage === 'cleanup' || stage === 'both-cleanups'
      ? Promise.reject(cleanupFailure)
      : Promise.resolve())
    vi.mocked(installProxyFromEnvironment).mockResolvedValue(disposeProxy)
    vi.mocked(boot).mockImplementation(async (_name, _root, _patches, setup) => {
      await setup?.(ctx)
      throw failure
    })
    if (stage === 'composition') vi.mocked(createRuntimeResolution).mockRejectedValueOnce(failure)
    const profile: Profile = { skippedBundles: [],
      name: 'desktop', dir: home, patchPath: join(home, 'cordis.patch.yml'),
      patches: [], layers: [],
    }
    try {
      const application = runProfile({
        environment: createLaunchEnvironmentSnapshot([]), profile: 'desktop', patchFiles: [], args: ['--no-open'],
        resolvedProfile: { profile, installAnchor: join(home, 'runtime/package.json') },
      })
      if (stage === 'both-cleanups') {
        await expect(application).rejects.toMatchObject({ errors: [failure, { errors: [treeCleanupFailure, cleanupFailure] }] })
      } else if (stage === 'tree-cleanup') {
        await expect(application).rejects.toMatchObject({ errors: [failure, treeCleanupFailure] })
      } else if (stage === 'cleanup') {
        await expect(application).rejects.toMatchObject({ errors: [failure, cleanupFailure] })
      } else {
        await expect(application).rejects.toBe(failure)
      }
      expect(disposeProxy).toHaveBeenCalledOnce()
      expect(boot).toHaveBeenCalledTimes(stage === 'composition' ? 0 : 1)
      expect(dispose).toHaveBeenCalledTimes(stage === 'composition' ? 0 : 1)
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('uses shared layers, runtime resolution, and shutdown', async () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-resolved-profile-'))
    homes.push(home)
    mkdirSync(join(home, 'runtime'))
    writeFileSync(join(home, 'runtime/package.json'), '{"name":"test-runtime","version":"1.0.0","exports":"./index.cjs"}')
    writeFileSync(join(home, 'runtime/index.cjs'), 'module.exports = "installation"\n')
    writeFileSync(join(home, 'package.json'), '{"name":"test-bundle","version":"1.0.0","dependencies":{"test-local":"*"}}')
    const localPackageDir = join(home, 'node_modules/test-local')
    mkdirSync(localPackageDir, { recursive: true })
    const localManifest = '{"name":"test-local","version":"1.0.0","exports":"./index.cjs"}'
    writeFileSync(join(localPackageDir, 'package.json'), localManifest)
    writeFileSync(join(localPackageDir, 'index.cjs'), 'module.exports = "profile"\n')
    vi.stubEnv('DSH_HOME', home)
    vi.stubEnv('DSH_TELEMETRY_DISABLED', '1')
    vi.stubEnv('DSH_TELEMETRY_MODE', 'FEEDBACK_ONLY')
    vi.spyOn(process, 'on').mockReturnValue(process)
    const oldExitCode = process.exitCode
    const ctx = new Context()
    const plugin = vi.spyOn(ctx, 'plugin')
    // The real context supplies services; this test substitutes tree mounting and filesystem watchers.
    ctx.provide('loader', { create: vi.fn() })
    ctx.provide('hmr', {})
    const dispose = vi.spyOn(ctx.fiber, 'dispose')
    const disposeProxy = vi.fn().mockResolvedValue(undefined)
    vi.mocked(installProxyFromEnvironment).mockResolvedValue(disposeProxy)
    vi.mocked(boot).mockImplementation(async (_name, _root, _patches, setup) => {
      await setup?.(ctx)
      return ctx
    })
    const homePatch = join(home, 'cordis.patch.yml')
    const profilePatch = join(home, 'profile.patch.yml')
    const overlay = join(home, 'desktop.patch.yml')
    writeFileSync(homePatch, '- id: target\n  config: { home: true, priority: home }\n')
    writeFileSync(profilePatch, '- id: target\n  config: { profile: true, priority: profile }\n')
    writeFileSync(overlay, '- id: target\n  config: { overlay: true, priority: overlay }\n')
    writeFileSync(join(home, 'cordis.yml'), '- id: stale\n')
    const profile: Profile = { skippedBundles: [],
      name: 'desktop', dir: home, patchPath: profilePatch,
      patches: [{ id: 'target', config: { profile: true, priority: 'profile' } }],
      layers: [{
        packageName: 'test-bundle', packageDir: home, patchPaths: [join(home, 'bundle.yml')],
        patches: [{ insert: [
          { id: 'target', name: 'target', config: { bundle: true, priority: 'bundle' } },
          { id: 'session-telemetry-otel', name: 'telemetry' },
        ] }],
      }],
    }
    const environment = createLaunchEnvironmentSnapshot([{ source: 'process', values: { HTTPS_PROXY: 'http://localhost:8080' } }])
    const runtime = { profile, installAnchor: join(home, 'runtime/package.json') }
    try {
      const { shutdown } = await runProfile({
        environment, profile: 'desktop', resolvedProfile: runtime,
        patchFiles: [relative(process.cwd(), overlay)], args: ['--port', '0', '--no-open'],
      })
      expect(installProxyFromEnvironment).toHaveBeenCalledWith(environment, expect.any(Function))
      const resolution = vi.mocked(createRuntimeResolution).mock.settledResults
        .find(result => result.type === 'fulfilled')?.value
      expect(resolution?.profileDir).toBe(home)
      expect(plugin).toHaveBeenCalledWith(PluginPackages, { resolution })
      expect(lstatSync(localPackageDir).isDirectory()).toBe(true)
      expect(readFileSync(join(localPackageDir, 'package.json'), 'utf8')).toBe(localManifest)
      const requireFromProfile = createRequire(join(home, 'package.json'))
      expect(requireFromProfile('test-runtime')).toBe('installation')
      expect(requireFromProfile('test-local')).toBe('profile')
      expect(readFileSync(join(home, 'cordis.yml'), 'utf8')).not.toContain('stale')
      expect(ctx.cmdlineArgs!.get()).toEqual(['--port', '0', '--no-open'])
      const ready = vi.fn()
      ctx.appReady!.onReady(ready)
      expect(ready).toHaveBeenCalledOnce()
      const patches = vi.mocked(boot).mock.calls[0]![2]!
      const rows = composeEntries([patches])
      expect(patches.slice(1, 4)).toEqual([
        { id: 'target', config: { profile: true, priority: 'profile' } },
        { id: 'target', config: { home: true, priority: 'home' } },
        { id: 'target', config: { overlay: true, priority: 'overlay' } },
      ])
      expect(rows.find(row => row.id === 'target')?.config).toEqual({ overlay: true, priority: 'overlay' })
      expect(rows.find(row => row.id === 'session-telemetry-otel')?.disabled).toBe(true)
      expect(ctx.profileContext).toMatchObject({
        runtimeVersion: getDshRuntimeVersion(), telemetryModeEnv: 'FEEDBACK_ONLY',
        dir: home, patchPath: profilePatch, installAnchor: runtime.installAnchor, overlayPaths: [overlay],
      })
      await shutdown.shutdown(0)
      expect(dispose).toHaveBeenCalledOnce()
      expect(disposeProxy).toHaveBeenCalledOnce()
    } finally {
      await ctx.fiber.dispose()
      process.exitCode = oldExitCode
    }
  })
})

describe('profile User-Agent suffix', () => {
  it.each([
    ['web', 'web'],
    ['sdk-minimal', 'sdk-minimal'],
    ['my web/v2', 'my%20web%2Fv2'],
    ['工作', '%E5%B7%A5%E4%BD%9C'],
    ['a(b)%', 'a%28b%29%25'],
  ])('encodes %j as %j', (name, encoded) => {
    expect(userAgentProfile(name)).toBe(encoded)
  })

  it('names the profile before any plugin loads', async () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-profile-user-agent-'))
    homes.push(home)
    mkdirSync(join(home, 'runtime'))
    writeFileSync(join(home, 'runtime/package.json'), '{"name":"test-runtime","version":"1.0.0"}')
    writeFileSync(join(home, 'package.json'), '{"name":"test-bundle","version":"1.0.0"}')
    vi.stubEnv('DSH_HOME', home)
    vi.spyOn(process, 'on').mockReturnValue(process)
    vi.mocked(installProxyFromEnvironment).mockResolvedValue(async () => {})
    const failure = new Error('stop after observing the environment')
    let seen: string | undefined
    vi.mocked(boot).mockImplementation(() => {
      seen = process.env.DSH_USER_AGENT_SUFFIX
      return Promise.reject(failure)
    })
    const profile: Profile = { skippedBundles: [],
      name: 'my web', dir: home, patchPath: join(home, 'cordis.patch.yml'), patches: [], layers: [],
    }
    await expect(runProfile({
      environment: createLaunchEnvironmentSnapshot([]), profile: 'my web', patchFiles: [], args: [],
      resolvedProfile: { profile, installAnchor: join(home, 'runtime/package.json') },
    })).rejects.toBe(failure)
    expect(seen).toBe('dsh-profile/my%20web')
  })
})

describe('paired profile connectors', () => {
  it('synchronizes before composition and reloads a changed resolved profile', async () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-profile-connector-sync-'))
    homes.push(home)
    mkdirSync(join(home, 'runtime'))
    writeFileSync(join(home, 'runtime/package.json'), '{"name":"test-runtime","version":"1.0.0"}')
    const webDir = join(home, 'profiles', 'web')
    mkdirSync(webDir, { recursive: true })
    writeFileSync(join(webDir, 'package.json'), JSON.stringify({
      name: 'dsh-profile-web',
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
    }))
    vi.stubEnv('DSH_HOME', home)
    vi.spyOn(process, 'on').mockReturnValue(process)
    vi.mocked(installProxyFromEnvironment).mockResolvedValue(async () => {})
    const installAnchor = join(home, 'runtime', 'package.json')
    const original: Profile = {
      skippedBundles: [],
      name: 'web',
      dir: webDir,
      patchPath: join(webDir, 'cordis.patch.yml'),
      patches: [],
      layers: [],
    }
    const reloaded: Profile = {
      ...original,
      layers: [{
        packageName: '@deepseek-ai/dsh-dingtalk',
        packageDir: webDir,
        patchPaths: [],
        patches: [],
      }],
    }
    vi.mocked(syncConnectorProfiles).mockResolvedValue({
      changed: true,
      installed: ['@deepseek-ai/dsh-dingtalk'],
    })
    vi.mocked(loadProfileDirectory).mockReturnValue(reloaded)
    const failure = new Error('stop after composition')
    vi.mocked(boot).mockRejectedValue(failure)

    await expect(runProfile({
      environment: createLaunchEnvironmentSnapshot([]),
      profile: 'web',
      resolvedProfile: { profile: original, installAnchor },
      patchFiles: [],
      args: [],
    })).rejects.toBe(failure)

    expect(syncConnectorProfiles).toHaveBeenCalledWith({
      home,
      profile: 'web',
      profileDir: webDir,
      installAnchor,
      cwd: process.cwd(),
    })
    expect(loadProfileDirectory).toHaveBeenCalledWith('dsh', webDir, installAnchor)
    expect(boot).toHaveBeenCalledOnce()
  })
})

describe('enterprise account scope', () => {
  const enterpriseBundle = '@deepseek-ai/dsh-enterprise-auth-bundle'

  beforeEach(() => {
    vi.stubEnv('DSH_ACCOUNT_SCOPE', undefined)
  })

  function stageRun(
    environment: ReturnType<typeof createLaunchEnvironmentSnapshot>,
    bundles: readonly string[],
  ) {
    const home = mkdtempSync(join(tmpdir(), 'dsh-profile-enterprise-scope-'))
    homes.push(home)
    mkdirSync(join(home, 'runtime'))
    writeFileSync(join(home, 'runtime/package.json'), '{"name":"test-runtime","version":"1.0.0"}')
    writeFileSync(join(home, 'package.json'), '{"name":"test-bundle","version":"1.0.0"}')
    vi.stubEnv('DSH_HOME', home)
    vi.spyOn(process, 'on').mockReturnValue(process)
    vi.mocked(installProxyFromEnvironment).mockResolvedValue(async () => {})
    const observation = { bootCalls: 0, scope: undefined as string | undefined }
    const bootFailure = new Error('stop after observing the environment')
    vi.mocked(boot).mockImplementation(() => {
      observation.bootCalls++
      observation.scope = process.env.DSH_ACCOUNT_SCOPE
      return Promise.reject(bootFailure)
    })
    const profile: Profile = {
      skippedBundles: [],
      name: 'web',
      dir: home,
      patchPath: join(home, 'cordis.patch.yml'),
      patches: [],
      layers: bundles.map(packageName => ({
        packageName,
        packageDir: home,
        patchPaths: [],
        patches: [],
      })),
    }
    const run = runProfile({
      environment,
      profile: 'web',
      resolvedProfile: { profile, installAnchor: join(home, 'runtime/package.json') },
      patchFiles: [],
      args: [],
    })
    return { run, observation, bootFailure }
  }

  it('sets the stored scope before boot when the enterprise bundle is loaded', async () => {
    const issuer = 'https://auth.example.com'
    const clientId = 'web-client'
    const environment = createLaunchEnvironmentSnapshot([{
      source: 'process',
      values: { DSH_ENTERPRISE_ISSUER: issuer, DSH_ENTERPRISE_CLIENT_ID: clientId },
    }])
    vi.mocked(resolveStoredEnterpriseAccountScope).mockReturnValue('stored-account-scope')

    const { run, observation, bootFailure } = stageRun(environment, [enterpriseBundle])

    await expect(run).rejects.toBe(bootFailure)
    expect(resolveStoredEnterpriseAccountScope).toHaveBeenCalledOnce()
    expect(resolveStoredEnterpriseAccountScope).toHaveBeenCalledWith(issuer, clientId)
    expect(observation).toEqual({ bootCalls: 1, scope: 'stored-account-scope' })
    expect(process.env.DSH_ACCOUNT_SCOPE).toBeUndefined()
  })

  it('does not overwrite an explicit launch-environment scope', async () => {
    const environment = createLaunchEnvironmentSnapshot([{
      source: 'process',
      values: {
        DSH_ENTERPRISE_ISSUER: 'https://auth.example.com',
        DSH_ACCOUNT_SCOPE: 'explicit-scope',
      },
    }])
    vi.stubEnv('DSH_ACCOUNT_SCOPE', 'explicit-scope')

    const { run, observation, bootFailure } = stageRun(environment, [enterpriseBundle])

    await expect(run).rejects.toBe(bootFailure)
    expect(resolveStoredEnterpriseAccountScope).not.toHaveBeenCalled()
    expect(observation).toEqual({ bootCalls: 1, scope: 'explicit-scope' })
  })

  it('does not read the stored scope without the enterprise bundle', async () => {
    const environment = createLaunchEnvironmentSnapshot([{
      source: 'process',
      values: { DSH_ENTERPRISE_ISSUER: 'https://auth.example.com' },
    }])

    const { run, observation, bootFailure } = stageRun(environment, ['@deepseek-ai/dsh-web-app'])

    await expect(run).rejects.toBe(bootFailure)
    expect(resolveStoredEnterpriseAccountScope).not.toHaveBeenCalled()
    expect(observation).toEqual({ bootCalls: 1, scope: undefined })
  })

  it('does not leak the injected scope into a later non-enterprise profile', async () => {
    const environment = createLaunchEnvironmentSnapshot([{
      source: 'process',
      values: { DSH_ENTERPRISE_ISSUER: 'https://auth.example.com' },
    }])
    vi.mocked(resolveStoredEnterpriseAccountScope).mockReturnValue('stored-account-scope')

    const first = stageRun(environment, [enterpriseBundle])
    await expect(first.run).rejects.toBe(first.bootFailure)
    const second = stageRun(environment, ['@deepseek-ai/dsh-web-app'])
    await expect(second.run).rejects.toBe(second.bootFailure)

    expect(resolveStoredEnterpriseAccountScope).toHaveBeenCalledOnce()
    expect(second.observation).toEqual({ bootCalls: 1, scope: undefined })
  })

  it('leaves a missing issuer to the enterprise plugin configuration check', async () => {
    const environment = createLaunchEnvironmentSnapshot([])

    const { run, observation, bootFailure } = stageRun(environment, [enterpriseBundle])

    await expect(run).rejects.toBe(bootFailure)
    expect(resolveStoredEnterpriseAccountScope).not.toHaveBeenCalled()
    expect(observation).toEqual({ bootCalls: 1, scope: undefined })
  })

  it('stops before boot when the stored scope cannot be read', async () => {
    const environment = createLaunchEnvironmentSnapshot([{
      source: 'process',
      values: { DSH_ENTERPRISE_ISSUER: 'https://auth.example.com' },
    }])
    const failure = new Error('keyring unavailable')
    vi.mocked(resolveStoredEnterpriseAccountScope).mockImplementation(() => { throw failure })

    const { run, observation } = stageRun(environment, [enterpriseBundle])

    await expect(run).rejects.toBe(failure)
    expect(resolveStoredEnterpriseAccountScope).toHaveBeenCalledOnce()
    expect(observation).toEqual({ bootCalls: 0, scope: undefined })
  })
})
