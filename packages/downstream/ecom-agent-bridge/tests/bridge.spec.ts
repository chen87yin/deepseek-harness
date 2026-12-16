import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { Context } from '@deepseek-ai/cordis'
import {
  BridgeRuntime,
  type BridgeAgentRunner,
  type BridgeRuntimeDependencies,
} from '../src/bridge.ts'
import type {
  ChromeManager,
  OwnedChrome,
  ChromeProcess,
} from '../src/chrome.ts'
import type { BridgeConfig } from '../src/config.ts'
import { BridgeError } from '../src/error.ts'
import type { LoginOperationControl } from '../src/login-tools.ts'
import type { SkillRunRequest, SkillRunResult } from '../src/agent-runtime.ts'
import type { TemplateRecord } from '../src/template.ts'

const ROOTS: string[] = []

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-bridge-runtime-'))
  ROOTS.push(root)
  return root
}

async function reportWorkspace(root: string): Promise<string> {
  const workspace = join(root, 'workspace')
  await mkdir(join(workspace, 'modules'), { recursive: true })
  await mkdir(join(workspace, 'output'), { recursive: true })
  await writeFile(join(workspace, 'input.json'), '{}')
  await writeFile(join(workspace, 'parameters.json'), '{}')
  await writeFile(join(workspace, 'modules', 'module-1.json'), '{}')
  return workspace
}

function config(root: string): BridgeConfig {
  return {
    chromeExecutablePath: 'C:\\Chrome\\chrome.exe',
    chromeStartupTimeoutMs: 30_000,
    chromeExitTimeoutMs: 15_000,
    templateRoot: join(root, 'templates'),
    templateMarkerPath: join(root, 'template.json'),
    profileRoot: join(root, 'profiles'),
    workspaceRoot: root,
    extensionId: 'dlioojcceacbffnbinpchecondjfkaje',
    loginSkillName: 'platform-login',
    reportSkillName: 'report-generation',
  }
}

function templateRecord(root: string): TemplateRecord {
  return {
    templateDirectory: join(root, 'template'),
    extensionId: 'dlioojcceacbffnbinpchecondjfkaje',
    extensionVersion: '0.1.0',
    chromeVersion: '147.0.0.0',
    initializedAt: '2026-12-16T10:00:00.000Z',
  }
}

class FakeChrome {
  readonly events: string[] = []
  readonly createCalls: string[] = []
  closeCalls = 0
  failClose = false
  browser: OwnedChrome | undefined

  readonly manager: Pick<ChromeManager, 'endAllChrome' | 'cleanupResiduals' | 'createSession' | 'closeSession'> = {
    endAllChrome: async () => {
      this.events.push('end-all')
    },
    cleanupResiduals: async (activeId?: string) => {
      this.events.push(`cleanup:${activeId ?? 'none'}`)
    },
    createSession: async (templateDirectory, bridgeSessionId) => {
      this.events.push('create-session')
      this.createCalls.push(templateDirectory)
      const process: ChromeProcess = {
        pid: 99,
        executablePath: 'C:\\Chrome\\chrome.exe',
        commandLine: `chrome.exe --user-data-dir=C:\\profiles\\${bridgeSessionId}`,
      }
      const browser: OwnedChrome = {
        bridgeSessionId,
        profileDirectory: `C:\\profiles\\${bridgeSessionId}\\profile`,
        cdpEndpoint: 'ws://127.0.0.1:9222/devtools/browser/test',
        process,
        close: async () => this.manager.closeSession(browser),
      }
      this.browser = browser
      return browser
    },
    closeSession: async () => {
      this.closeCalls++
      this.events.push('close-session')
      if (this.failClose) throw new BridgeError('PROFILE_CLEANUP_FAILED')
      this.browser = undefined
    },
  }
}

type RunnerMode = 'complete' | 'cancel' | 'ignore-cancel'

class FakeRunner implements BridgeAgentRunner {
  readonly requests: Array<{ kind: 'login' | 'report'; request: SkillRunRequest<unknown> }> = []
  mode: RunnerMode = 'complete'
  loginSucceeds = true
  private release: (() => void) | undefined
  readonly started = Promise.withResolvers<undefined>()

  async run<T>(request: SkillRunRequest<T>): Promise<SkillRunResult<T>> {
    this.requests.push({ kind: request.kind, request: request as SkillRunRequest<unknown> })
    await request.setup?.({} as Context, { id: 'agent' } as Agent)
    this.started.resolve(undefined)
    if (this.mode === 'cancel') {
      await new Promise<void>((resolve) => {
        request.signal?.addEventListener('abort', () => resolve(), { once: true })
      })
      return { status: 'cancelled' }
    }
    if (this.mode === 'ignore-cancel') {
      await new Promise<void>((resolve) => {
        this.release = resolve
      })
    }
    try {
      if (request.kind === 'report') {
        const cwd = request.cwd
        await writeFile(join(cwd, 'output', 'report.html'), '<h1>Report</h1>')
        await writeFile(join(cwd, 'output', 'data.md'), '# Data\n')
        await writeFile(join(cwd, 'output', 'data.json'), '{"rows":[]}')
      }
      return {
        status: 'completed',
        value: request.accept === undefined ? undefined as T : request.accept({ id: 'agent' } as Agent),
      }
    } catch (error) {
      return { status: 'failed', error }
    }
  }

  finishIgnoringCancel(): void {
    this.release?.()
  }
}

function fakeTemplates(record: TemplateRecord) {
  let ready = true
  const sync = vi.fn(async (request: { state: string }) => ({
    accepted: true as const,
    state: request.state as 'ready' | 'not_initialized' | 'stale' | 'error',
  }))
  const templates = {
    sync,
    requireReady: () => {
      if (!ready) throw new BridgeError('TEMPLATE_NOT_READY')
      return record
    },
  } satisfies BridgeRuntimeDependencies['templates']
  return {
    templates,
    sync,
    setReady(value: boolean) {
      ready = value
    },
  }
}

function harness(root: string, runner = new FakeRunner(), chrome = new FakeChrome()) {
  const template = fakeTemplates(templateRecord(root))
  let loginControl: LoginOperationControl | undefined
  const loginCancel = vi.fn(async () => {})
  const loginClear = vi.fn()
  const mountLoginTools = vi.fn(async (_ctx: Context, options: { cancelAgent?: () => Promise<void> }) => {
    let cancelled = false
    loginControl = {
      result: () => !cancelled && runner.loginSucceeds ? { succeeded: true } : undefined,
      clearCredentials: loginClear,
      cancel: async () => {
        cancelled = true
        loginClear()
        await options.cancelAgent?.()
        await loginCancel()
      },
    }
    return loginControl
  })
  const mountReportTools = vi.fn((_ctx: Context, _workspace: string) => {})
  const dependencies: BridgeRuntimeDependencies = {
    config: config(root),
    templates: template.templates,
    chrome: chrome.manager,
    agentRunner: runner,
    mountLoginTools,
    mountReportTools,
  }
  return {
    runtime: new BridgeRuntime(dependencies),
    template,
    chrome,
    runner,
    mountLoginTools,
    mountReportTools,
    loginCancel,
    loginClear,
    get loginControl() {
      return loginControl
    },
  }
}

afterEach(async () => {
  await Promise.all(ROOTS.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('BridgeRuntime login and browser lifecycle', () => {
  it('synchronizes template metadata without touching Chrome', async () => {
    const root = await tempRoot()
    const test = harness(root)

    const result = await test.runtime.invoke({
      type: 'request',
      requestId: '2f8fbc6e-3df4-4a0a-9dc1-45c7995df0be',
      method: 'bridge.syncChromeTemplate',
      params: {
        state: 'stale',
        templateDirectory: 'C:\\template',
        extensionId: 'dlioojcceacbffnbinpchecondjfkaje',
        extensionVersion: '0.1.0',
        chromeVersion: '147.0.0.0',
        initializedAt: '2026-12-16T10:00:00.000Z',
        reason: null,
      },
    })

    expect(result).toEqual({ accepted: true, state: 'stale' })
    expect(test.chrome.events).toEqual([])
  })

  it('closes all Chrome, cleans residuals, and launches one browser before login', async () => {
    const root = await tempRoot()
    const test = harness(root)

    const result = await test.runtime.loginPlatform({
      bridgeSessionId: 'report:1:attempt:1',
      loginProfiles: [{
        platform: 'TAOBAO',
        loginUrl: 'https://example.test/login',
        loginAccount: 'account',
        loginPassword: 'secret-password',
      }],
    })

    expect(result).toEqual({ loginSucceeded: true, browserKeptOpen: true })
    expect(test.chrome.events).toEqual([
      'end-all',
      'cleanup:none',
      'create-session',
    ])
    expect(test.mountLoginTools).toHaveBeenCalledOnce()
    expect(JSON.stringify(test.runner.requests[0]!.request.message)).not.toContain('secret-password')
    expect(test.loginClear).toHaveBeenCalledOnce()
  })

  it('rejects login when the template is unavailable or another session owns Chrome', async () => {
    const root = await tempRoot()
    const test = harness(root)
    test.template.setReady(false)
    const profiles = [{
      platform: 'TAOBAO',
      loginUrl: 'https://example.test/login',
      loginAccount: 'account',
      loginPassword: 'secret',
    }]

    await expect(test.runtime.loginPlatform({
      bridgeSessionId: 'session-1',
      loginProfiles: profiles,
    })).rejects.toMatchObject({ code: 'TEMPLATE_NOT_READY' })

    test.template.setReady(true)
    await test.runtime.loginPlatform({ bridgeSessionId: 'session-1', loginProfiles: profiles })
    await expect(test.runtime.loginPlatform({
      bridgeSessionId: 'session-2',
      loginProfiles: profiles,
    })).rejects.toMatchObject({ code: 'BRIDGE_SESSION_BUSY' })
    expect(test.chrome.createCalls).toHaveLength(1)
  })

  it('keeps Chrome after login failure so the caller can close it', async () => {
    const root = await tempRoot()
    const test = harness(root)
    test.runner.loginSucceeds = false
    const profiles = [{
      platform: 'TAOBAO',
      loginUrl: 'https://example.test/login',
      loginAccount: 'account',
      loginPassword: 'secret',
    }]

    await expect(test.runtime.loginPlatform({
      bridgeSessionId: 'session-1',
      loginProfiles: profiles,
    })).rejects.toMatchObject({ code: 'LOGIN_FAILED' })
    expect(test.chrome.events).not.toContain('close-session')
    await expect(test.runtime.closeBrowser({
      bridgeSessionId: 'session-1',
      reason: 'failed',
    })).resolves.toEqual({ closed: true, profileRemoved: true })
  })

  it('rejects report while the same browser is open and allows it once after close', async () => {
    const root = await tempRoot()
    const workspace = await reportWorkspace(root)
    const test = harness(root)
    const profiles = [{
      platform: 'TAOBAO',
      loginUrl: 'https://example.test/login',
      loginAccount: 'account',
      loginPassword: 'secret',
    }]
    await test.runtime.loginPlatform({ bridgeSessionId: 'session-1', loginProfiles: profiles })

    await expect(test.runtime.generateReport({
      bridgeSessionId: 'session-1',
      workspaceDirectory: workspace,
    })).rejects.toMatchObject({ code: 'BROWSER_STILL_OPEN' })

    await test.runtime.closeBrowser({ bridgeSessionId: 'session-1', reason: 'completed' })
    await expect(test.runtime.generateReport({
      bridgeSessionId: 'session-1',
      workspaceDirectory: workspace,
    })).resolves.toMatchObject({
      artifacts: [
        { type: 'HTML', path: 'output/report.html', sizeBytes: 15 },
        { type: 'MARKDOWN', path: 'output/data.md', sizeBytes: 7 },
        { type: 'JSON', path: 'output/data.json', sizeBytes: 11 },
      ],
    })
  })

  it('restores browser ownership when close fails so the caller can retry', async () => {
    const root = await tempRoot()
    const test = harness(root)
    await test.runtime.loginPlatform({
      bridgeSessionId: 'session-1',
      loginProfiles: [{
        platform: 'TAOBAO',
        loginUrl: 'https://example.test/login',
        loginAccount: 'account',
        loginPassword: 'secret',
      }],
    })
    test.chrome.failClose = true

    await expect(test.runtime.closeBrowser({
      bridgeSessionId: 'session-1',
      reason: 'completed',
    })).rejects.toMatchObject({ code: 'PROFILE_CLEANUP_FAILED' })
    test.chrome.failClose = false
    await expect(test.runtime.closeBrowser({
      bridgeSessionId: 'session-1',
      reason: 'completed',
    })).resolves.toEqual({ closed: true, profileRemoved: true })
    expect(test.chrome.closeCalls).toBe(2)
  })
})

describe('BridgeRuntime reports, cancellation, and disposal', () => {
  it('generates a report without a browser and returns validated artifacts', async () => {
    const root = await tempRoot()
    const workspace = await reportWorkspace(root)
    const test = harness(root)

    await expect(test.runtime.generateReport({
      bridgeSessionId: 'report-only',
      workspaceDirectory: workspace,
    })).resolves.toMatchObject({
      artifacts: [{ type: 'HTML' }, { type: 'MARKDOWN' }, { type: 'JSON' }],
    })
    expect(test.chrome.events).toEqual([])
    expect(test.runner.requests[0]!.request.kind).toBe('report')
    expect(test.mountReportTools).toHaveBeenCalledWith(expect.anything(), workspace)
  })

  it('rejects a workspace outside the configured root', async () => {
    const root = await tempRoot()
    const other = await tempRoot()
    const test = harness(root)

    await expect(test.runtime.generateReport({
      bridgeSessionId: 'report-only',
      workspaceDirectory: other,
    })).rejects.toMatchObject({ code: 'INVALID_WORKSPACE' })
  })

  it('cancels a waiting login and waits for the original operation to settle', async () => {
    const root = await tempRoot()
    const test = harness(root)
    test.runner.mode = 'cancel'
    const pending = test.runtime.loginPlatform({
      bridgeSessionId: 'session-1',
      loginProfiles: [{
        platform: 'TAOBAO',
        loginUrl: 'https://example.test/login',
        loginAccount: 'account',
        loginPassword: 'secret',
      }],
    })
    await test.runner.started.promise

    await expect(test.runtime.cancelOperation({
      bridgeSessionId: 'session-1',
      target: 'login',
      reason: 'USER_CANCELLED',
    })).resolves.toEqual({ cancelled: true })
    await expect(pending).rejects.toMatchObject({ code: 'LOGIN_CANCELLED' })
    expect(test.chrome.events).not.toContain('close-session')
  })

  it('gives cancellation priority after a login result is recorded but before settlement', async () => {
    const root = await tempRoot()
    const test = harness(root)
    test.runner.mode = 'ignore-cancel'
    const pending = test.runtime.loginPlatform({
      bridgeSessionId: 'session-1',
      loginProfiles: [{
        platform: 'TAOBAO',
        loginUrl: 'https://example.test/login',
        loginAccount: 'account',
        loginPassword: 'secret',
      }],
    })
    await test.runner.started.promise
    const cancelling = test.runtime.cancelOperation({
      bridgeSessionId: 'session-1',
      target: 'login',
      reason: 'USER_CANCELLED',
    })
    test.runner.finishIgnoringCancel()

    await expect(cancelling).resolves.toEqual({ cancelled: true })
    await expect(pending).rejects.toMatchObject({ code: 'LOGIN_CANCELLED' })
  })

  it('cancels a report without returning partial artifacts', async () => {
    const root = await tempRoot()
    const workspace = await reportWorkspace(root)
    const test = harness(root)
    test.runner.mode = 'cancel'
    const pending = test.runtime.generateReport({
      bridgeSessionId: 'report-only',
      workspaceDirectory: workspace,
    })
    await test.runner.started.promise

    await expect(test.runtime.cancelOperation({
      bridgeSessionId: 'report-only',
      target: 'report',
      reason: 'USER_CANCELLED',
    })).resolves.toEqual({ cancelled: true })
    await expect(pending).rejects.toMatchObject({ code: 'REPORT_CANCELLED' })
  })

  it('closes an owned browser and removes its profile during runtime disposal', async () => {
    const root = await tempRoot()
    const test = harness(root)
    await test.runtime.loginPlatform({
      bridgeSessionId: 'session-1',
      loginProfiles: [{
        platform: 'TAOBAO',
        loginUrl: 'https://example.test/login',
        loginAccount: 'account',
        loginPassword: 'secret',
      }],
    })

    await test.runtime.dispose()

    expect(test.chrome.closeCalls).toBe(1)
  })
})
