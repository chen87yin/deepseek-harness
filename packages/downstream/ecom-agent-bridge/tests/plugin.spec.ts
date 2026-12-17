import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { BridgeAgentRunner } from '../src/agent-runtime.ts'
import { ChromeManager, type OwnedChrome } from '../src/chrome.ts'
import type { BridgeConfig } from '../src/config.ts'
import {
  activateBridge,
  createDefaultBridgeDependencies,
} from '../src/plugin.ts'
import { NamedPipeServer, type BridgeRequestHandler } from '../src/server.ts'

const roots: string[] = []
const COMPLETED_RUNNER: BridgeAgentRunner = {
  run: async () => ({ status: 'completed', value: undefined as never }),
}
const FAILING_RUNNER: BridgeAgentRunner = {
  run: async () => ({ status: 'failed', error: new Error('login failed') }),
}

async function config(): Promise<BridgeConfig> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-bridge-plugin-'))
  roots.push(root)
  return {
    chromeExecutablePath: 'C:\\Chrome\\chrome.exe',
    chromeStartupTimeoutMs: 30_000,
    chromeExitTimeoutMs: 15_000,
    templateRoot: join(root, 'templates'),
    templateMarkerPath: join(root, 'template.json'),
    profileRoot: join(root, 'profiles'),
    workspaceRoot: join(root, 'jobs'),
    extensionId: 'dlioojcceacbffnbinpchecondjfkaje',
    loginSkillName: 'platform-login',
    reportSkillName: 'report-generation',
  }
}

async function readyConfig(): Promise<{ values: BridgeConfig; canonicalDirectory: string }> {
  const values = await config()
  const templateDirectory = join(values.templateRoot, 'chrome-template')
  await mkdir(templateDirectory, { recursive: true })
  const canonicalDirectory = await realpath(templateDirectory)
  await writeFile(values.templateMarkerPath, JSON.stringify({
    schemaVersion: 1,
    state: 'ready',
    templateDirectory: canonicalDirectory,
    extensionId: values.extensionId,
    extensionVersion: '0.1.0',
    chromeVersion: '147.0.0.0',
    initializedAt: '2026-12-16T10:00:00.000Z',
  }))
  return { values, canonicalDirectory }
}

async function browserWithCloseFailure(serverCloseFails: boolean) {
  const { values, canonicalDirectory } = await readyConfig()
  let handler: BridgeRequestHandler | undefined
  let dispose: (() => Promise<void>) | undefined
  const events: string[] = []
  const ctx = Object.assign(Object.create(null) as Context, {
    agents: {},
    skills: {},
    effect(create: () => () => Promise<void>) {
      dispose = create()
      return () => {}
    },
  })
  const browser: OwnedChrome = {
    bridgeSessionId: 'session-1',
    profileDirectory: 'C:\\profiles\\profile',
    process: { pid: 1, executablePath: 'chrome.exe', commandLine: '' },
    close: async () => {},
  }
  const chrome = {
    endAllChrome: async () => {},
    cleanupResiduals: async () => {},
    createSession: async () => browser,
    closeSession: async () => {
      throw new Error('runtime cleanup')
    },
  }
  const server = {
    start: async () => ({
      protocolVersion: 1 as const,
      pipeName: 'pipe',
      authToken: 'token',
      pid: 1,
      startedAt: '2026-12-16T10:00:00.000Z',
    }),
    stopAccepting: () => {},
    close: async () => {
      events.push('close')
      if (serverCloseFails) throw new Error('server cleanup failed')
    },
  }
  await activateBridge(ctx, values, {
    chrome: () => chrome,
    server: (runtimeHandler) => {
      handler = runtimeHandler
      return server
    },
    agentRunner: () => FAILING_RUNNER,
  })
  await handler!.invoke({
    type: 'request',
    requestId: '2f8fbc6e-3df4-4a0a-9dc1-45c7995df0be',
    method: 'bridge.syncChromeTemplate',
    params: {
      state: 'ready',
      templateDirectory: canonicalDirectory,
      extensionId: values.extensionId,
      extensionVersion: '0.1.0',
      chromeVersion: '147.0.0.0',
      initializedAt: '2026-12-16T10:00:00.000Z',
      reason: null,
    },
  })
  return { handler: handler!, dispose: dispose!, events }
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('bridge plugin activation', () => {
  it('cleans residual state before accepting callers and closes the server on disposal', async () => {
    const events: string[] = []
    let dispose: (() => Promise<void>) | undefined
    const ctx = Object.assign(Object.create(null) as Context, {
      agents: {},
      skills: {},
      effect(create: () => () => Promise<void>) {
        dispose = create()
        return () => {}
      },
    })
    const chrome = {
      endAllChrome: async () => {},
      cleanupResiduals: async () => {
        events.push('cleanup')
      },
      createSession: async () => {
        throw new Error('unexpected create')
      },
      closeSession: async () => {},
    }
    const server = {
      start: async () => {
        events.push('start')
        return {
          protocolVersion: 1 as const,
          pipeName: 'pipe',
          authToken: 'token',
          pid: 1,
          startedAt: '2026-12-16T10:00:00.000Z',
        }
      },
      stopAccepting: () => {
        events.push('stop-accepting')
      },
      close: async () => {
        events.push('close')
      },
    }
    const agentRunner = COMPLETED_RUNNER

    await activateBridge(ctx, await config(), {
      chrome: () => chrome,
      server: () => server,
      agentRunner: () => agentRunner,
    })

    expect(events).toEqual(['cleanup', 'start'])
    await dispose!()
    expect(events).toEqual(['cleanup', 'start', 'stop-accepting', 'close'])
  })

  it('rolls back when the pipe cannot start', async () => {
    const events: string[] = []
    const ctx = Object.assign(Object.create(null) as Context, {
      agents: {},
      skills: {},
      effect(create: () => () => Promise<void>) {
        create()
        return () => {}
      },
    })
    const chrome = {
      endAllChrome: async () => {},
      cleanupResiduals: async () => {
        events.push('cleanup')
      },
      createSession: async () => {
        throw new Error('unexpected create')
      },
      closeSession: async () => {},
    }
    const server = {
      start: async () => {
        events.push('start')
        throw new Error('pipe failed')
      },
      stopAccepting: () => {
        events.push('stop-accepting')
      },
      close: async () => {
        events.push('close')
      },
    }
    const agentRunner = COMPLETED_RUNNER

    await expect(activateBridge(ctx, await config(), {
      chrome: () => chrome,
      server: () => server,
      agentRunner: () => agentRunner,
    }))
      .rejects.toThrow('pipe failed')
    expect(events).toEqual(['cleanup', 'start', 'stop-accepting', 'close'])
  })

  it('passes synchronized template ownership checks through the activated runtime', async () => {
    const values = await config()
    const templateDirectory = join(values.templateRoot, 'chrome-template')
    await mkdir(templateDirectory, { recursive: true })
    const canonicalDirectory = await realpath(templateDirectory)
    await writeFile(values.templateMarkerPath, JSON.stringify({
      schemaVersion: 1,
      state: 'ready',
      templateDirectory: canonicalDirectory,
      extensionId: values.extensionId,
      extensionVersion: '0.1.0',
      chromeVersion: '147.0.0.0',
      initializedAt: '2026-12-16T10:00:00.000Z',
    }))
    let handler: BridgeRequestHandler | undefined
    const ctx = Object.assign(Object.create(null) as Context, {
      agents: {},
      skills: {},
      effect(create: () => () => Promise<void>) {
        create()
        return () => {}
      },
    })
    const chrome = {
      endAllChrome: async () => {},
      cleanupResiduals: async () => {},
      createSession: async () => {
        throw new Error('unexpected create')
      },
      closeSession: async () => {},
    }
    const server = {
      start: async () => ({
        protocolVersion: 1 as const,
        pipeName: 'pipe',
        authToken: 'token',
        pid: 1,
        startedAt: '2026-12-16T10:00:00.000Z',
      }),
      stopAccepting: () => {},
      close: async () => {},
    }
    await activateBridge(ctx, values, {
      chrome: () => chrome,
      server: (runtimeHandler) => {
        handler = runtimeHandler
        return server
      },
      agentRunner: () => COMPLETED_RUNNER,
    })

    await expect(handler!.invoke({
      type: 'request',
      requestId: '2f8fbc6e-3df4-4a0a-9dc1-45c7995df0be',
      method: 'bridge.syncChromeTemplate',
      params: {
        state: 'ready',
        templateDirectory: canonicalDirectory,
        extensionId: values.extensionId,
        extensionVersion: '0.1.0',
        chromeVersion: '147.0.0.0',
        initializedAt: '2026-12-16T10:00:00.000Z',
        reason: null,
      },
    })).resolves.toEqual({ accepted: true, state: 'ready' })
  })

  it('constructs production Chrome, Agent runner, and Named Pipe dependencies without starting them', async () => {
    const dependencies = createDefaultBridgeDependencies()
    const values = await config()
    const ctx = Object.assign(Object.create(null) as Context, {
      agents: { create: vi.fn() },
      skills: { get: vi.fn(async () => undefined) },
      agentDefaultModel: {
        currentSelection: () => ({ provider: 'default-provider', model: 'default-model' }),
      },
      get: vi.fn(() => undefined),
    })
    const chrome = dependencies.chrome(values)
    const runner = dependencies.agentRunner(ctx)
    const server = dependencies.server({
      invoke: async () => undefined,
    })

    expect(chrome).toBeInstanceOf(ChromeManager)
    expect(server).toBeInstanceOf(NamedPipeServer)
    await expect(runner.run({
      kind: 'report',
      bridgeSessionId: 'session-1',
      cwd: 'C:\\workspace',
      skillName: 'missing',
      message: 'Generate.',
    })).resolves.toMatchObject({ status: 'failed' })
  })

  it('still closes the pipe when runtime disposal fails', async () => {
    const test = await browserWithCloseFailure(false)
    await expect(test.handler.invoke({
      type: 'request',
      requestId: '2f8fbc6e-3df4-4a0a-9dc1-45c7995df0be',
      method: 'bridge.loginPlatform',
      params: {
        bridgeSessionId: 'session-1',
        loginProfiles: [{
          platform: 'TAOBAO',
          loginUrl: 'https://example.test/login',
          loginAccount: 'account',
          loginPassword: 'secret',
        }],
      },
    })).rejects.toMatchObject({ code: 'LOGIN_FAILED' })

    await expect(test.dispose()).rejects.toThrow('runtime cleanup')
    expect(test.events).toEqual(['close'])
  })

  it('reports the start failure when rollback cleanup also fails', async () => {
    const ctx = Object.assign(Object.create(null) as Context, {
      agents: {},
      skills: {},
      effect(create: () => () => Promise<void>) {
        create()
        return () => {}
      },
    })
    const chrome = {
      endAllChrome: async () => {},
      cleanupResiduals: async () => {},
      createSession: async () => {
        throw new Error('unexpected create')
      },
      closeSession: async () => {},
    }
    const server = {
      start: async () => {
        throw new Error('primary start failure')
      },
      stopAccepting: () => {},
      // oxlint-disable-next-line typescript/prefer-promise-reject-errors -- exercises foreign non-Error cleanup failure.
      close: () => Promise.reject('secondary close failure'),
    }

    await expect(activateBridge(ctx, await config(), {
      chrome: () => chrome,
      server: () => server,
      agentRunner: () => COMPLETED_RUNNER,
    })).rejects.toThrow('primary start failure')
  })

  it('wraps a non-Error activation failure in a stable bridge error', async () => {
    const ctx = Object.assign(Object.create(null) as Context, {
      agents: {},
      skills: {},
      effect(create: () => () => Promise<void>) {
        create()
        return () => {}
      },
    })
    const chrome = {
      endAllChrome: async () => {},
      cleanupResiduals: async () => {},
      createSession: async () => {
        throw new Error('unexpected create')
      },
      closeSession: async () => {},
    }
    const server = {
      // oxlint-disable-next-line typescript/prefer-promise-reject-errors -- exercises foreign non-Error startup failure.
      start: () => Promise.reject('foreign start failure'),
      stopAccepting: () => {},
      close: async () => {},
    }

    await expect(activateBridge(ctx, await config(), {
      chrome: () => chrome,
      server: () => server,
      agentRunner: () => COMPLETED_RUNNER,
    })).rejects.toMatchObject({ code: 'BRIDGE_SERVER_ERROR' })
  })

  it('preserves a runtime disposal failure when server cleanup also fails', async () => {
    const test = await browserWithCloseFailure(true)
    await expect(test.handler.invoke({
      type: 'request',
      requestId: '2f8fbc6e-3df4-4a0a-9dc1-45c7995df0be',
      method: 'bridge.loginPlatform',
      params: {
        bridgeSessionId: 'session-1',
        loginProfiles: [{
          platform: 'TAOBAO',
          loginUrl: 'https://example.test/login',
          loginAccount: 'account',
          loginPassword: 'secret',
        }],
      },
    })).rejects.toMatchObject({ code: 'LOGIN_FAILED' })

    await expect(test.dispose()).rejects.toThrow('runtime cleanup')
    expect(test.events).toEqual(['close'])
  })
})
