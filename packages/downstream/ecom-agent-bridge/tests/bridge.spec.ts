import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { Context } from '@deepseek-ai/cordis'
import {
  BridgeRuntime,
  createBridgeAgentRunner,
  type BridgeRuntimeDependencies,
} from '../src/bridge.ts'
import type {
  ChromeManager,
  OwnedChrome,
  ChromeProcess,
} from '../src/chrome.ts'
import type { BridgeConfig } from '../src/config.ts'
import { BridgeError, type BridgeErrorCode } from '../src/error.ts'
import type { LoginOperationControl } from '../src/login-tools.ts'
import type {
  BridgeAgentRunner,
  SkillRunRequest,
  SkillRunResult,
} from '../src/agent-runtime.ts'
import {
  collectArtifacts,
  validateWorkspaceInputs,
} from '../src/artifacts.ts'
import { prepareReportWorkspace } from '../src/report-tools.ts'
import type { TemplateRecord } from '../src/template.ts'

const ROOTS: string[] = []
const REQUEST_ID = '2f8fbc6e-3df4-4a0a-9dc1-45c7995df0be'
const FAKE_CONTEXT = Object.create(null) as Context
const FAKE_AGENT = Object.assign(Object.create(null) as Agent, { id: 'agent' })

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

function loginParams(bridgeSessionId: string) {
  return {
    bridgeSessionId,
    loginProfiles: [{
      platform: 'TAOBAO',
      loginUrl: 'https://example.test/login',
      loginAccount: 'account',
      loginPassword: 'secret',
    }],
  }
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
  failEndAll = false
  failCleanup = false
  failCreate = false
  failClose = false
  failCloseError: BridgeErrorCode = 'PROFILE_CLEANUP_FAILED'
  onEndAll: (() => void) | undefined
  browser: OwnedChrome | undefined

  readonly manager: Pick<ChromeManager, 'endAllChrome' | 'cleanupResiduals' | 'createSession' | 'closeSession'> = {
    endAllChrome: async () => {
      this.events.push('end-all')
      if (this.failEndAll) throw new BridgeError('CHROME_CLOSE_FAILED')
      this.onEndAll?.()
    },
    cleanupResiduals: async (activeId?: string) => {
      this.events.push(`cleanup:${activeId ?? 'none'}`)
      if (this.failCleanup) throw new BridgeError('PROFILE_CLEANUP_FAILED')
    },
    createSession: async (templateDirectory, bridgeSessionId) => {
      this.events.push('create-session')
      if (this.failCreate) throw new BridgeError('CHROME_LAUNCH_FAILED')
      this.createCalls.push(templateDirectory)
      const process: ChromeProcess = {
        pid: 99,
        executablePath: 'C:\\Chrome\\chrome.exe',
        commandLine: `chrome.exe --user-data-dir=C:\\profiles\\${bridgeSessionId}`,
      }
      const browser: OwnedChrome = {
        bridgeSessionId,
        profileDirectory: `C:\\profiles\\${bridgeSessionId}\\profile`,
        process,
        close: async () => this.manager.closeSession(browser),
      }
      this.browser = browser
      return browser
    },
    closeSession: async () => {
      this.closeCalls++
      this.events.push('close-session')
      if (this.failClose) throw new BridgeError(this.failCloseError)
      this.browser = undefined
    },
  }
}

function holdClose(chrome: FakeChrome) {
  const entered = Promise.withResolvers<undefined>()
  const release = Promise.withResolvers<undefined>()
  const closeSession = chrome.manager.closeSession
  chrome.manager.closeSession = async (browser: OwnedChrome) => {
    entered.resolve(undefined)
    await release.promise
    await closeSession(browser)
  }
  return {
    entered: entered.promise,
    release: () => {
      release.resolve(undefined)
    },
  }
}

type RunnerMode = 'complete' | 'cancel' | 'ignore-cancel' | 'failed' | 'throw' | 'throw-on-cancel'

class FakeRunner implements BridgeAgentRunner {
  readonly requests: Array<{ kind: 'login' | 'report'; request: SkillRunRequest<unknown> }> = []
  mode: RunnerMode = 'complete'
  loginSucceeds = true
  failureError: unknown = new Error('runner failed')
  writeArtifacts = true
  invokeSetup = true
  private release: (() => void) | undefined
  readonly started = Promise.withResolvers<undefined>()

  async run<T>(request: SkillRunRequest<T>): Promise<SkillRunResult<T>> {
    this.requests.push({ kind: request.kind, request })
    if (this.invokeSetup) await request.setup?.(FAKE_CONTEXT, FAKE_AGENT)
    this.started.resolve(undefined)
    if (this.mode === 'cancel') {
      await new Promise<void>((resolve) => {
        request.signal?.addEventListener('abort', () => { resolve() }, { once: true })
      })
      return { status: 'cancelled' }
    }
    if (this.mode === 'throw-on-cancel') {
      await new Promise<void>((resolve) => {
        request.signal?.addEventListener('abort', () => { resolve() }, { once: true })
      })
      throw this.failureError
    }
    if (this.mode === 'throw') throw this.failureError
    if (this.mode === 'ignore-cancel') {
      await new Promise<void>((resolve) => {
        this.release = resolve
      })
    }
    if (this.mode === 'failed') return { status: 'failed', error: this.failureError }
    try {
      if (request.kind === 'report' && this.writeArtifacts) {
        const cwd = request.cwd
        await writeFile(join(cwd, 'output', 'report.html'), '<h1>Report</h1>')
        await writeFile(join(cwd, 'output', 'data.md'), '# Data\n')
        await writeFile(join(cwd, 'output', 'data.json'), '{"rows":[]}')
      }
      return {
        status: 'completed',
        value: request.accept === undefined ? undefined as T : request.accept(FAKE_AGENT),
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

function harness(
  root: string,
  runner = new FakeRunner(),
  chrome = new FakeChrome(),
  overrides: Partial<BridgeRuntimeDependencies> = {},
) {
  const template = fakeTemplates(templateRecord(root))
  let loginControl: LoginOperationControl | undefined
  const loginCancel = vi.fn(async () => {})
  const mountLoginTools = vi.fn(async (_ctx: Context, options: { cancelAgent?: () => Promise<void> }) => {
    let cancelled = false
    loginControl = {
      result: () => !cancelled && runner.loginSucceeds ? { succeeded: true } : undefined,
      cancel: async () => {
        cancelled = true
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
    validateWorkspaceInputs,
    prepareReportWorkspace,
    collectArtifacts,
    ...overrides,
  }
  return {
    runtime: new BridgeRuntime(dependencies),
    template,
    chrome,
    runner,
    mountLoginTools,
    mountReportTools,
    loginCancel,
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
    expect(test.runner.requests[0]!.request.message).toContain('"loginPassword":"secret-password"')
    expect(test.runner.requests[0]!.request.message).toContain('CUA')
    expect(test.runner.requests[0]!.request.message).not.toContain('mcp__playwright')
    expect(test.runner.requests[0]!.request.message).toContain('cua.listApps()')
    expect(test.runner.requests[0]!.request.message).toContain('requireRunningChrome = true')
    expect(test.runner.requests[0]!.request.message).toContain('Never call cua.getApp on an isRunning:false entry')
    expect(test.runner.requests[0]!.request.message).toContain('bridge_login_result')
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

  it('rejects close for another active session and allows only a missing browser to report no active browser', async () => {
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

    await expect(test.runtime.closeBrowser({
      bridgeSessionId: 'session-2',
      reason: 'failed',
    })).rejects.toMatchObject({ code: 'BRIDGE_SESSION_BUSY' })
    await test.runtime.closeBrowser({ bridgeSessionId: 'session-1', reason: 'completed' })
    await expect(test.runtime.closeBrowser({
      bridgeSessionId: 'session-1',
      reason: 'completed',
    })).rejects.toMatchObject({ code: 'NO_ACTIVE_BROWSER' })
  })

  it.each(['failed', 'cancelled'] as const)(
    'releases the bridge session after a %s browser close',
    async (reason) => {
      const root = await tempRoot()
      const test = harness(root)
      const profiles = [{
        platform: 'TAOBAO',
        loginUrl: 'https://example.test/login',
        loginAccount: 'account',
        loginPassword: 'secret',
      }]
      await test.runtime.loginPlatform({ bridgeSessionId: 'session-1', loginProfiles: profiles })

      await test.runtime.closeBrowser({ bridgeSessionId: 'session-1', reason })

      await expect(test.runtime.loginPlatform({
        bridgeSessionId: 'session-1',
        loginProfiles: profiles,
      })).resolves.toEqual({ loginSucceeded: true, browserKeptOpen: true })
    },
  )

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
      skillName: 'report-generation',
      shopName: '测试店铺',
    })).rejects.toMatchObject({ code: 'BROWSER_STILL_OPEN' })

    await test.runtime.closeBrowser({ bridgeSessionId: 'session-1', reason: 'completed' })
    await expect(test.runtime.generateReport({
      bridgeSessionId: 'session-1',
      workspaceDirectory: workspace,
      skillName: 'report-generation',
      shopName: '测试店铺',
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
  it('runs the report skill named by the request instead of deployment config', async () => {
    const root = await tempRoot()
    const workspace = await reportWorkspace(root)
    const test = harness(root)

    await test.runtime.generateReport({
      bridgeSessionId: 'report-only',
      workspaceDirectory: workspace,
      skillName: 'inventory-weekly-report',
      shopName: '测试店铺',
    })

    expect(test.runner.requests[0]!.request.skillName).toBe('inventory-weekly-report')
  })

  it('includes the requested shop name in the report task', async () => {
    const root = await tempRoot()
    const workspace = await reportWorkspace(root)
    const test = harness(root)

    await test.runtime.generateReport({
      bridgeSessionId: 'report-only',
      workspaceDirectory: workspace,
      skillName: 'report-generation',
      shopName: '南窗物香氛旗舰店',
    })

    expect(test.runner.requests[0]!.request.message).toContain(
      'Shop name: 南窗物香氛旗舰店',
    )
  })

  it('generates a report without a browser and returns validated artifacts', async () => {
    const root = await tempRoot()
    const workspace = await reportWorkspace(root)
    const test = harness(root)

    await expect(test.runtime.generateReport({
      bridgeSessionId: 'report-only',
      workspaceDirectory: workspace,
      skillName: 'report-generation',
      shopName: '测试店铺',
    })).resolves.toMatchObject({
      artifacts: [{ type: 'HTML' }, { type: 'MARKDOWN' }, { type: 'JSON' }],
    })
    expect(test.chrome.events).toEqual([])
    expect(test.runner.requests[0]!.request.kind).toBe('report')
    expect(test.mountReportTools).toHaveBeenCalledWith(expect.anything(), workspace)
    const message = test.runner.requests[0]!.request.message
    expect(message).toContain('input.json is report configuration, not business data')
    expect(message).toContain('parameters.json')
    expect(message).toContain('modules/<id>.json')
    expect(message).toContain('{ ok, matched, data: rows }')
    expect(message).toContain('Skip modules whose data array is empty')
    expect(message).toContain('If every module data array is empty, still generate an empty report successfully')
  })

  it('tells the report Agent to follow the requested skill verification procedure', async () => {
    const root = await tempRoot()
    const workspace = await reportWorkspace(root)
    const test = harness(root)

    await test.runtime.generateReport({
      bridgeSessionId: 'report-only',
      workspaceDirectory: workspace,
      skillName: 'report-generation',
      shopName: '测试店铺',
    })

    const message = test.runner.requests[0]!.request.message
    expect(message).toContain('Generate all three artifacts from one model')
    expect(message).toContain('After all three artifacts exist, follow the verification procedure named by the requested report skill')
    expect(message).toContain('Run only verification commands named by that skill')
    expect(message).toContain('do not search for or invent a separate verifier')
    expect(message).toContain('If the skill states that its build command performs verification, stop after that command succeeds')
    expect(message).toContain('Do not use CUA or manually launch or inspect a browser')
    expect(message).toContain('A passing self-check or verification run is the stop condition')
  })

  it('rejects a workspace outside the configured root', async () => {
    const root = await tempRoot()
    const other = await tempRoot()
    const test = harness(root)

    await expect(test.runtime.generateReport({
      bridgeSessionId: 'report-only',
      workspaceDirectory: other,
      skillName: 'report-generation',
      shopName: '测试店铺',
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
      skillName: 'report-generation',
      shopName: '测试店铺',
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

  it('dispatches every method through invoke and identifies only the owned profile', async () => {
    const root = await tempRoot()
    const workspace = await reportWorkspace(root)
    const test = harness(root)
    const login = {
      bridgeSessionId: 'session-1',
      loginProfiles: [{
        platform: 'TAOBAO',
        loginUrl: 'https://example.test/login',
        loginAccount: 'account',
        loginPassword: 'secret',
      }],
    }

    expect(test.runtime.isSessionProfile('C:\\profiles\\other\\profile')).toBe(false)
    await expect(test.runtime.invoke({
      type: 'request',
      requestId: REQUEST_ID,
      method: 'bridge.loginPlatform',
      params: login,
    })).resolves.toEqual({ loginSucceeded: true, browserKeptOpen: true })
    expect(test.runtime.isSessionProfile(test.chrome.browser!.profileDirectory)).toBe(true)
    expect(test.runtime.isSessionProfile('C:\\profiles\\other\\profile')).toBe(false)

    await expect(test.runtime.invoke({
      type: 'request',
      requestId: REQUEST_ID,
      method: 'bridge.generateReport',
      params: {
        bridgeSessionId: 'session-1',
        workspaceDirectory: workspace,
        skillName: 'report-generation',
        shopName: '测试店铺',
      },
    })).rejects.toMatchObject({ code: 'BROWSER_STILL_OPEN' })
    await expect(test.runtime.invoke({
      type: 'request',
      requestId: REQUEST_ID,
      method: 'bridge.closeBrowser',
      params: { bridgeSessionId: 'session-1', reason: 'completed' },
    })).resolves.toEqual({ closed: true, profileRemoved: true })
    await expect(test.runtime.invoke({
      type: 'request',
      requestId: REQUEST_ID,
      method: 'bridge.generateReport',
      params: {
        bridgeSessionId: 'session-1',
        workspaceDirectory: workspace,
        skillName: 'report-generation',
        shopName: '测试店铺',
      },
    })).resolves.toMatchObject({
      artifacts: [
        { type: 'HTML', path: 'output/report.html' },
        { type: 'MARKDOWN', path: 'output/data.md' },
        { type: 'JSON', path: 'output/data.json' },
      ],
    })
    await expect(test.runtime.invoke({
      type: 'request',
      requestId: REQUEST_ID,
      method: 'bridge.cancelOperation',
      params: { bridgeSessionId: 'session-1', target: 'login', reason: 'USER_CANCELLED' },
    })).resolves.toEqual({ cancelled: false })
  })

  it('rejects use after disposal, missing-browser close, and duplicate disposal', async () => {
    const root = await tempRoot()
    const test = harness(root)

    await expect(test.runtime.closeBrowser({
      bridgeSessionId: 'missing',
      reason: 'failed',
    })).rejects.toMatchObject({ code: 'NO_ACTIVE_BROWSER' })
    await test.runtime.dispose()
    await expect(test.runtime.dispose()).resolves.toBeUndefined()
    await expect(test.runtime.syncChromeTemplate({
      state: 'stale',
      templateDirectory: 'C:\\template',
      extensionId: 'dlioojcceacbffnbinpchecondjfkaje',
      extensionVersion: '0.1.0',
      chromeVersion: '147.0.0.0',
      initializedAt: '2026-12-16T10:00:00.000Z',
      reason: null,
    })).rejects.toMatchObject({ code: 'BRIDGE_SESSION_BUSY' })
  })

  it.each([
    ['endAllChrome', 'CHROME_CLOSE_FAILED'],
    ['cleanupResiduals', 'PROFILE_CLEANUP_FAILED'],
    ['createSession', 'CHROME_LAUNCH_FAILED'],
  ] as const)('releases login state when %s fails before browser ownership', async (phase, code) => {
    const root = await tempRoot()
    const test = harness(root)
    if (phase === 'endAllChrome') test.chrome.failEndAll = true
    else if (phase === 'cleanupResiduals') test.chrome.failCleanup = true
    else test.chrome.failCreate = true
    const params = {
      bridgeSessionId: 'session-1',
      loginProfiles: [{
        platform: 'TAOBAO',
        loginUrl: 'https://example.test/login',
        loginAccount: 'account',
        loginPassword: 'secret',
      }],
    }

    await expect(test.runtime.loginPlatform(params)).rejects.toMatchObject({ code })
    test.chrome.failEndAll = false
    test.chrome.failCleanup = false
    test.chrome.failCreate = false
    await expect(test.runtime.loginPlatform(params)).resolves.toEqual({
      loginSucceeded: true,
      browserKeptOpen: true,
    })
  })

  it('maps raw login failures and supports cancellation before login tools mount', async () => {
    const root = await tempRoot()
    const raw = harness(root)
    raw.runner.mode = 'failed'
    raw.runner.failureError = new Error('model failure')
    raw.runner.invokeSetup = false
    const rawPromise = raw.runtime.loginPlatform({
      bridgeSessionId: 'session-1',
      loginProfiles: [{
        platform: 'TAOBAO',
        loginUrl: 'https://example.test/login',
        loginAccount: 'account',
        loginPassword: 'secret',
      }],
    })
    await raw.runner.started.promise
    await expect(rawPromise).rejects.toMatchObject({ code: 'LOGIN_FAILED' })

    const cancelled = harness(root)
    cancelled.runner.mode = 'ignore-cancel'
    cancelled.runner.invokeSetup = false
    const pending = cancelled.runtime.loginPlatform({
      bridgeSessionId: 'session-2',
      loginProfiles: [{
        platform: 'TAOBAO',
        loginUrl: 'https://example.test/login',
        loginAccount: 'account',
        loginPassword: 'secret',
      }],
    })
    await cancelled.runner.started.promise
    const cancelling = cancelled.runtime.cancelOperation({
      bridgeSessionId: 'session-2',
      target: 'login',
      reason: 'USER_CANCELLED',
    })
    cancelled.runner.finishIgnoringCancel()
    await expect(cancelling).resolves.toEqual({ cancelled: true })
    await expect(pending).rejects.toMatchObject({ code: 'LOGIN_CANCELLED' })
  })

  it('maps a login failure with no cause and retains the browser for later close', async () => {
    const root = await tempRoot()
    const test = harness(root)
    test.runner.mode = 'failed'
    test.runner.failureError = undefined

    await expect(test.runtime.loginPlatform({
      bridgeSessionId: 'session-1',
      loginProfiles: [{
        platform: 'TAOBAO',
        loginUrl: 'https://example.test/login',
        loginAccount: 'account',
        loginPassword: 'secret',
      }],
    })).rejects.toMatchObject({ code: 'LOGIN_FAILED' })
    expect(test.chrome.events).toContain('create-session')
  })

  it('maps report input, runner, preparation, and artifact failures to public errors', async () => {
    const root = await tempRoot()
    const workspace = await reportWorkspace(root)
    const missing = harness(root)
    await rm(join(workspace, 'parameters.json'))
    await expect(missing.runtime.generateReport({
      bridgeSessionId: 'invalid-input',
      workspaceDirectory: workspace,
      skillName: 'report-generation',
      shopName: '测试店铺',
    })).rejects.toMatchObject({ code: 'INVALID_WORKSPACE' })

    await writeFile(join(workspace, 'parameters.json'), '{}')
    const rawFailure = harness(root)
    rawFailure.runner.mode = 'failed'
    rawFailure.runner.failureError = new Error('report model failed')
    await expect(rawFailure.runtime.generateReport({
      bridgeSessionId: 'runner-failure',
      workspaceDirectory: workspace,
      skillName: 'report-generation',
      shopName: '测试店铺',
    })).rejects.toMatchObject({ code: 'REPORT_GENERATION_FAILED' })

    const noArtifacts = harness(root)
    noArtifacts.runner.writeArtifacts = false
    await expect(noArtifacts.runtime.generateReport({
      bridgeSessionId: 'missing-artifacts',
      workspaceDirectory: workspace,
      skillName: 'report-generation',
      shopName: '测试店铺',
    })).rejects.toMatchObject({ code: 'REPORT_GENERATION_FAILED' })

    const outside = await tempRoot()
    await rm(join(workspace, 'output'), { recursive: true, force: true })
    await symlink(outside, join(workspace, 'output'), process.platform === 'win32' ? 'junction' : 'dir')
    const prepared = harness(root)
    await expect(prepared.runtime.generateReport({
      bridgeSessionId: 'bad-output',
      workspaceDirectory: workspace,
      skillName: 'report-generation',
      shopName: '测试店铺',
    })).rejects.toMatchObject({ code: 'INVALID_WORKSPACE' })
  })

  it('cancels an active login during disposal and reports browser cleanup failure', async () => {
    const root = await tempRoot()
    const active = harness(root)
    active.runner.mode = 'ignore-cancel'
    const pending = active.runtime.loginPlatform({
      bridgeSessionId: 'session-1',
      loginProfiles: [{
        platform: 'TAOBAO',
        loginUrl: 'https://example.test/login',
        loginAccount: 'account',
        loginPassword: 'secret',
      }],
    })
    await active.runner.started.promise
    const disposing = active.runtime.dispose()
    active.runner.finishIgnoringCancel()
    await expect(disposing).resolves.toBeUndefined()
    await expect(pending).rejects.toMatchObject({ code: 'LOGIN_CANCELLED' })
    expect(active.chrome.closeCalls).toBe(1)

    const cleanupFailure = harness(root)
    await cleanupFailure.runtime.loginPlatform({
      bridgeSessionId: 'session-2',
      loginProfiles: [{
        platform: 'TAOBAO',
        loginUrl: 'https://example.test/login',
        loginAccount: 'account',
        loginPassword: 'secret',
      }],
    })
    cleanupFailure.chrome.failClose = true
    await expect(cleanupFailure.runtime.dispose()).rejects.toMatchObject({
      code: 'PROFILE_CLEANUP_FAILED',
    })
  })

  it('forwards generic agent requests through the production runner adapter', async () => {
    const run = vi.fn(async () => ({ status: 'cancelled' as const }))
    const runner = createBridgeAgentRunner(run)
    const request = {
      kind: 'report' as const,
      bridgeSessionId: 'session-1',
      cwd: 'C:\\workspace',
      skillName: 'report-generation',
      message: 'Generate.',
    }

    await expect(runner.run(request)).resolves.toEqual({ status: 'cancelled' })
    expect(run).toHaveBeenCalledWith(request)
  })

  it('cancels login before browser creation when the abort lands during Chrome shutdown', async () => {
    const root = await tempRoot()
    const test = harness(root)
    const cancelled = Promise.withResolvers<{ cancelled: boolean }>()
    test.chrome.onEndAll = () => {
      void test.runtime.cancelOperation({
        bridgeSessionId: 'session-1',
        target: 'login',
        reason: 'USER_CANCELLED',
      }).then(cancelled.resolve)
    }

    const pending = test.runtime.loginPlatform({
      bridgeSessionId: 'session-1',
      loginProfiles: [{
        platform: 'TAOBAO',
        loginUrl: 'https://example.test/login',
        loginAccount: 'account',
        loginPassword: 'secret',
      }],
    })

    await expect(pending).rejects.toMatchObject({ code: 'LOGIN_CANCELLED' })
    await expect(cancelled.promise).resolves.toEqual({ cancelled: true })
    expect(test.chrome.createCalls).toEqual([])
  })

  it('maps runner exceptions as failed and preserves cancellation when they throw after abort', async () => {
    const root = await tempRoot()
    const raw = harness(root)
    raw.runner.mode = 'throw'
    raw.runner.failureError = new Error('runner threw')
    await expect(raw.runtime.loginPlatform({
      bridgeSessionId: 'session-1',
      loginProfiles: [{
        platform: 'TAOBAO',
        loginUrl: 'https://example.test/login',
        loginAccount: 'account',
        loginPassword: 'secret',
      }],
    })).rejects.toMatchObject({ code: 'LOGIN_FAILED' })

    const aborted = harness(root)
    aborted.runner.mode = 'throw-on-cancel'
    aborted.runner.failureError = new Error('runner threw after cancel')
    const pending = aborted.runtime.loginPlatform({
      bridgeSessionId: 'session-2',
      loginProfiles: [{
        platform: 'TAOBAO',
        loginUrl: 'https://example.test/login',
        loginAccount: 'account',
        loginPassword: 'secret',
      }],
    })
    await aborted.runner.started.promise
    await expect(aborted.runtime.cancelOperation({
      bridgeSessionId: 'session-2',
      target: 'login',
      reason: 'USER_CANCELLED',
    })).resolves.toEqual({ cancelled: true })
    await expect(pending).rejects.toMatchObject({ code: 'LOGIN_CANCELLED' })
  })

  it('maps report runner exceptions and catches cancellation during workspace validation', async () => {
    const root = await tempRoot()
    const workspace = await reportWorkspace(root)
    const raw = harness(root)
    raw.runner.mode = 'throw'
    raw.runner.failureError = new Error('report runner threw')
    await expect(raw.runtime.generateReport({
      bridgeSessionId: 'raw-report',
      workspaceDirectory: workspace,
      skillName: 'report-generation',
      shopName: '测试店铺',
    })).rejects.toMatchObject({ code: 'REPORT_GENERATION_FAILED' })

    const aborted = harness(root)
    aborted.runner.mode = 'throw-on-cancel'
    aborted.runner.failureError = new Error('report runner threw after cancel')
    const pending = aborted.runtime.generateReport({
      bridgeSessionId: 'aborted-report',
      workspaceDirectory: workspace,
      skillName: 'report-generation',
      shopName: '测试店铺',
    })
    await aborted.runner.started.promise
    await expect(aborted.runtime.cancelOperation({
      bridgeSessionId: 'aborted-report',
      target: 'report',
      reason: 'USER_CANCELLED',
    })).resolves.toEqual({ cancelled: true })
    await expect(pending).rejects.toMatchObject({ code: 'REPORT_CANCELLED' })

    const validating = Promise.withResolvers<undefined>()
    const release = Promise.withResolvers<undefined>()
    const duringValidation = harness(root, undefined, undefined, {
      validateWorkspaceInputs: async () => {
        validating.resolve(undefined)
        await release.promise
      },
    })
    const validationPending = duringValidation.runtime.generateReport({
      bridgeSessionId: 'validation-report',
      workspaceDirectory: workspace,
      skillName: 'report-generation',
      shopName: '测试店铺',
    })
    await validating.promise
    const cancelling = duringValidation.runtime.cancelOperation({
      bridgeSessionId: 'validation-report',
      target: 'report',
      reason: 'USER_CANCELLED',
    })
    release.resolve(undefined)
    await expect(cancelling).resolves.toEqual({ cancelled: true })
    await expect(validationPending).rejects.toMatchObject({ code: 'REPORT_CANCELLED' })
  })

  it('contains an active-operation cancellation failure during disposal', async () => {
    const root = await tempRoot()
    const test = harness(root)
    test.runner.mode = 'cancel'
    test.loginCancel.mockRejectedValueOnce(new Error('login cancel failed'))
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

    await expect(test.runtime.dispose()).rejects.toThrow('login cancel failed')
    await expect(pending).rejects.toMatchObject({ code: 'LOGIN_CANCELLED' })
  })

  it('normalizes a non-Error cancellation failure during disposal', async () => {
    const root = await tempRoot()
    const test = harness(root)
    test.runner.mode = 'cancel'
    test.loginCancel.mockRejectedValueOnce('foreign cancellation failure')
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

    await expect(test.runtime.dispose()).rejects.toMatchObject({ code: 'BRIDGE_SESSION_BUSY' })
    await expect(pending).rejects.toMatchObject({ code: 'LOGIN_CANCELLED' })
  })
})

describe('BridgeRuntime session reset', () => {
  it('returns false without touching Chrome when the Bridge is idle', async () => {
    const test = harness(await tempRoot())

    await expect(test.runtime.invoke({
      type: 'request',
      requestId: REQUEST_ID,
      method: 'bridge.resetSession',
      params: {},
    })).resolves.toEqual({ reset: false })
    expect(test.chrome.closeCalls).toBe(0)
  })

  it('closes an owned browser and restores idle operation', async () => {
    const test = harness(await tempRoot())
    await test.runtime.loginPlatform(loginParams('session-1'))

    await expect(test.runtime.resetSession()).resolves.toEqual({ reset: true })
    expect(test.chrome.closeCalls).toBe(1)
    await expect(test.runtime.loginPlatform(loginParams('session-2'))).resolves.toEqual({
      loginSucceeded: true,
      browserKeptOpen: true,
    })
  })

  it('clears a retained browser-closed interaction without closing another browser', async () => {
    const test = harness(await tempRoot())
    await test.runtime.loginPlatform(loginParams('session-1'))
    await test.runtime.closeBrowser({ bridgeSessionId: 'session-1', reason: 'completed' })

    await expect(test.runtime.resetSession()).resolves.toEqual({ reset: true })
    await expect(test.runtime.resetSession()).resolves.toEqual({ reset: false })
    expect(test.chrome.closeCalls).toBe(1)
  })

  it('cancels and waits for an active login before closing its browser', async () => {
    const test = harness(await tempRoot())
    test.runner.mode = 'ignore-cancel'
    const pending = test.runtime.loginPlatform(loginParams('session-1'))
    void pending.catch(() => {})
    await test.runner.started.promise
    const cancelEntered = Promise.withResolvers<undefined>()
    test.loginCancel.mockImplementationOnce(async () => {
      cancelEntered.resolve(undefined)
    })

    let resetSettled = false
    const reset = test.runtime.resetSession()
    void reset.then(() => {
      resetSettled = true
    })
    await cancelEntered.promise
    expect(resetSettled).toBe(false)
    expect(test.chrome.closeCalls).toBe(0)

    test.runner.finishIgnoringCancel()
    await expect(pending).rejects.toMatchObject({ code: 'LOGIN_CANCELLED' })
    await expect(reset).resolves.toEqual({ reset: true })
    expect(test.chrome.closeCalls).toBe(1)
  })

  it('cancels and waits for an active report without closing a browser', async () => {
    const root = await tempRoot()
    const workspace = await reportWorkspace(root)
    const test = harness(root)
    test.runner.mode = 'ignore-cancel'
    const pending = test.runtime.generateReport({
      bridgeSessionId: 'report-1',
      workspaceDirectory: workspace,
      skillName: 'report-generation',
      shopName: '测试店铺',
    })
    void pending.catch(() => {})
    await test.runner.started.promise
    const cancelEntered = Promise.withResolvers<undefined>()
    test.runner.requests[0]!.request.signal?.addEventListener('abort', () => {
      cancelEntered.resolve(undefined)
    }, { once: true })

    let resetSettled = false
    const reset = test.runtime.resetSession()
    void reset.then(() => {
      resetSettled = true
    })
    await cancelEntered.promise
    expect(resetSettled).toBe(false)

    test.runner.finishIgnoringCancel()
    await expect(pending).rejects.toMatchObject({ code: 'REPORT_CANCELLED' })
    await expect(reset).resolves.toEqual({ reset: true })
    expect(test.chrome.closeCalls).toBe(0)
  })

  it.each(['CHROME_CLOSE_FAILED', 'PROFILE_CLEANUP_FAILED'] as const)(
    'keeps the session busy after %s and succeeds on retry',
    async (code) => {
      const test = harness(await tempRoot())
      await test.runtime.loginPlatform(loginParams('session-1'))
      test.chrome.failClose = true
      test.chrome.failCloseError = code

      await expect(test.runtime.resetSession()).rejects.toMatchObject({ code })
      await expect(test.runtime.loginPlatform(loginParams('session-2'))).rejects.toMatchObject({
        code: 'BRIDGE_SESSION_BUSY',
      })

      test.chrome.failClose = false
      await expect(test.runtime.resetSession()).resolves.toEqual({ reset: true })
      expect(test.chrome.closeCalls).toBe(2)
    },
  )

  it('maps an unexpected cleanup failure to BRIDGE_RESET_FAILED', async () => {
    const test = harness(await tempRoot())
    await test.runtime.loginPlatform(loginParams('session-1'))
    const closeSession = test.chrome.manager.closeSession
    test.chrome.manager.closeSession = async () => {
      throw new Error('foreign cleanup failure')
    }

    await expect(test.runtime.resetSession()).rejects.toMatchObject({
      code: 'BRIDGE_RESET_FAILED',
    })

    test.chrome.manager.closeSession = closeSession
    await expect(test.runtime.resetSession()).resolves.toEqual({ reset: true })
  })

  it('coalesces concurrent reset requests into one cleanup', async () => {
    const test = harness(await tempRoot())
    await test.runtime.loginPlatform(loginParams('session-1'))
    const close = holdClose(test.chrome)

    const first = test.runtime.resetSession()
    const second = test.runtime.resetSession()
    await close.entered
    close.release()

    await expect(Promise.all([first, second])).resolves.toEqual([
      { reset: true },
      { reset: true },
    ])
    expect(test.chrome.closeCalls).toBe(1)
  })

  it('blocks normal operations while reset is running', async () => {
    const test = harness(await tempRoot())
    await test.runtime.loginPlatform(loginParams('session-1'))
    const close = holdClose(test.chrome)

    const reset = test.runtime.resetSession()
    const resetResult = expect(reset).resolves.toEqual({ reset: true })
    await close.entered
    await expect(test.runtime.syncChromeTemplate({
      state: 'stale',
      templateDirectory: 'C:\\template',
      extensionId: 'dlioojcceacbffnbinpchecondjfkaje',
      extensionVersion: '0.1.0',
      chromeVersion: '147.0.0.0',
      initializedAt: '2026-12-16T10:00:00.000Z',
      reason: null,
    })).rejects.toMatchObject({ code: 'BRIDGE_SESSION_BUSY' })

    close.release()
    await resetResult
  })

  it('makes runtime disposal wait for an in-flight reset', async () => {
    const test = harness(await tempRoot())
    await test.runtime.loginPlatform(loginParams('session-1'))
    const close = holdClose(test.chrome)

    const reset = test.runtime.resetSession()
    const resetResult = expect(reset).resolves.toEqual({ reset: true })
    await close.entered
    let disposed = false
    const disposing = test.runtime.dispose()
    const disposeResult = expect(disposing).resolves.toBeUndefined()
    void disposing.then(() => {
      disposed = true
    })
    await Promise.resolve()
    expect(disposed).toBe(false)

    close.release()
    await resetResult
    await disposeResult
    expect(test.chrome.closeCalls).toBe(1)
  })

  it('surfaces an in-flight reset failure and retries cleanup during disposal', async () => {
    const test = harness(await tempRoot())
    await test.runtime.loginPlatform(loginParams('session-1'))
    const closeSession = test.chrome.manager.closeSession
    const closeEntered = Promise.withResolvers<undefined>()
    const releaseClose = Promise.withResolvers<undefined>()
    let closeCalls = 0
    test.chrome.manager.closeSession = async (browser: OwnedChrome) => {
      closeCalls++
      if (closeCalls === 1) {
        closeEntered.resolve(undefined)
        await releaseClose.promise
        throw new BridgeError('PROFILE_CLEANUP_FAILED')
      }
      await closeSession(browser)
    }

    const reset = test.runtime.resetSession()
    void reset.catch(() => {})
    await closeEntered.promise
    const disposing = test.runtime.dispose()
    void disposing.catch(() => {})
    releaseClose.resolve(undefined)

    await expect(reset).rejects.toMatchObject({ code: 'PROFILE_CLEANUP_FAILED' })
    await expect(disposing).rejects.toMatchObject({ code: 'PROFILE_CLEANUP_FAILED' })
    expect(closeCalls).toBe(2)
  })

  it('waits for login settlement when cancellation control rejects', async () => {
    const test = harness(await tempRoot())
    test.runner.mode = 'ignore-cancel'
    const pending = test.runtime.loginPlatform(loginParams('session-1'))
    void pending.catch(() => {})
    await test.runner.started.promise
    const cancelEntered = Promise.withResolvers<undefined>()
    test.loginCancel.mockImplementationOnce(async () => {
      cancelEntered.resolve(undefined)
      throw new Error('login cancel failed')
    })

    let resetOutcome: unknown = 'pending'
    const reset = test.runtime.resetSession().then(
      (value) => {
        resetOutcome = value
      },
      (error: unknown) => {
        resetOutcome = error
      },
    )
    await cancelEntered.promise
    expect(resetOutcome).toBe('pending')

    test.runner.finishIgnoringCancel()
    await expect(pending).rejects.toMatchObject({ code: 'LOGIN_CANCELLED' })
    await reset
    expect(resetOutcome).toEqual({ reset: true })
  })
})
