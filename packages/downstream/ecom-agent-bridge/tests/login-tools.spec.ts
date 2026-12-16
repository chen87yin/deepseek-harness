import { describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { ToolDefinition, ToolRunContext } from '@deepseek-ai/dsh-tools'
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import {
  CdpLoginBrowser,
  LoginToolError,
  mountLoginTools,
  type CdpConnection,
  type LoginBrowser,
} from '../src/login-tools.ts'

const PROFILES = [{
  platform: 'TAOBAO',
  loginUrl: 'https://example.test/login',
  loginAccount: 'secret-account',
  loginPassword: 'secret-password',
}] as const

function tool(
  name: string,
  execute: ToolDefinition['execute'] = async () => ({ ok: true }),
): ToolDefinition {
  return {
    name,
    description: `test ${name}`,
    parameters: { type: 'object', properties: {} },
    output: {
      schema: { type: 'object' },
      render: () => [{ type: 'text', text: 'ok' }],
    },
    execute,
  }
}

function context() {
  const definitions = new Map<string, ToolDefinition>()
  let root: unknown
  const scoped = Object.assign(Object.create(null) as Context, {
    tools: {
      setRoot(registry: unknown) {
        root = registry
        return () => {}
      },
      register(definition: ToolDefinition) {
        definitions.set(definition.name, definition)
        return () => {}
      },
    },
    isolate() {
      return scoped
    },
  })
  return {
    ctx: scoped,
    definitions,
    root: () => root,
  }
}

function runContext(signal: AbortSignal): ToolRunContext {
  return { signal } as ToolRunContext
}

describe('mountLoginTools', () => {
  it('mounts only the attached browser tools plus credential and result tools', async () => {
    const fake = context()
    const browser: LoginBrowser = {
      fill: async () => ({ filled: true, submitted: false }),
    }

    const control = await mountLoginTools(fake.ctx, {
      chrome: {
        bridgeSessionId: 'session-1',
        profileDirectory: 'C:\\profiles\\profile',
        cdpEndpoint: 'ws://127.0.0.1:9222/devtools/browser/test',
        process: { pid: 1, executablePath: 'chrome.exe', commandLine: '' },
        close: async () => {},
      },
      profiles: [...PROFILES],
      browser,
      mountBrowser: async (ctx, endpoint) => {
        expect(endpoint).toBe('ws://127.0.0.1:9222/devtools/browser/test')
        ctx.tools.register(tool('mcp__playwright-mcp__browser_navigate'))
      },
      cancelAgent: async () => {},
    })

    expect(fake.root()).toBeInstanceOf(NativeToolRegistry)
    expect([...fake.definitions.keys()].sort()).toEqual([
      'bridge_login_fill',
      'bridge_login_result',
      'mcp__playwright-mcp__browser_navigate',
    ])
    expect(control.result()).toBeUndefined()
  })

  it('rejects unknown platforms through typed tool arguments', async () => {
    const fake = context()
    const browser: LoginBrowser = {
      fill: async () => ({ filled: true, submitted: false }),
    }
    await mountLoginTools(fake.ctx, {
      chrome: {
        bridgeSessionId: 'session-1',
        profileDirectory: 'C:\\profiles\\profile',
        cdpEndpoint: 'ws://127.0.0.1:9222/devtools/browser/test',
        process: { pid: 1, executablePath: 'chrome.exe', commandLine: '' },
        close: async () => {},
      },
      profiles: [...PROFILES],
      browser,
      mountBrowser: async () => {},
      cancelAgent: async () => {},
    })

    await expect(fake.definitions.get('bridge_login_fill')!.execute({
      platform: 'UNKNOWN',
      accountSelector: '#account',
      passwordSelector: '#password',
    }, runContext(new AbortController().signal))).rejects.toMatchObject({
      name: 'ToolArgsError',
      code: 'INVALID_ARGS',
    })
  })

  it('fills credentials without returning account or password and records login success', async () => {
    const fake = context()
    const fill = vi.fn<LoginBrowser['fill']>(async () => ({ filled: true, submitted: true }))
    const control = await mountLoginTools(fake.ctx, {
      chrome: {
        bridgeSessionId: 'session-1',
        profileDirectory: 'C:\\profiles\\profile',
        cdpEndpoint: 'ws://127.0.0.1:9222/devtools/browser/test',
        process: { pid: 1, executablePath: 'chrome.exe', commandLine: '' },
        close: async () => {},
      },
      profiles: [...PROFILES],
      browser: { fill },
      mountBrowser: async () => {},
      cancelAgent: async () => {},
    })
    const fillTool = fake.definitions.get('bridge_login_fill')!
    const resultTool = fake.definitions.get('bridge_login_result')!
    const signal = new AbortController().signal

    expect(Object.keys((fillTool.parameters as { properties: Record<string, unknown> }).properties))
      .not.toContain('loginPassword')
    expect(fillTool.output.render({}, { filled: true, submitted: true })).toEqual([
      { type: 'text', text: '{"filled":true,"submitted":true}' },
    ])
    expect(resultTool.output.render({}, { recorded: true })).toEqual([
      { type: 'text', text: '{"recorded":true}' },
    ])
    const filled = await fillTool.execute({
      platform: 'TAOBAO',
      accountSelector: '#account',
      passwordSelector: '#password',
      submitSelector: '#submit',
    }, runContext(signal))

    expect(filled).toEqual({ filled: true, submitted: true })
    expect(JSON.stringify(filled)).not.toContain('secret-account')
    expect(JSON.stringify(filled)).not.toContain('secret-password')
    expect(fill).toHaveBeenCalledWith(
      'ws://127.0.0.1:9222/devtools/browser/test',
      PROFILES[0],
      {
        accountSelector: '#account',
        passwordSelector: '#password',
        submitSelector: '#submit',
      },
      signal,
    )
    await fillTool.execute({
      platform: 'TAOBAO',
      accountSelector: '#account',
      passwordSelector: '#password',
    }, runContext(signal))
    expect(fill.mock.calls[1]![2]).not.toHaveProperty('submitSelector')

    await expect(resultTool.execute({
      succeeded: true,
      reason: 'verified account',
    }, runContext(signal))).resolves.toEqual({ recorded: true })
    expect(control.result()).toEqual({ succeeded: true })
  })

  it('clears credentials and requests agent cancellation', async () => {
    const fake = context()
    const cancelAgent = vi.fn(async () => {})
    const control = await mountLoginTools(fake.ctx, {
      chrome: {
        bridgeSessionId: 'session-1',
        profileDirectory: 'C:\\profiles\\profile',
        cdpEndpoint: 'ws://127.0.0.1:9222/devtools/browser/test',
        process: { pid: 1, executablePath: 'chrome.exe', commandLine: '' },
        close: async () => {},
      },
      profiles: [...PROFILES],
      browser: { fill: async () => ({ filled: true, submitted: false }) },
      mountBrowser: async () => {},
      cancelAgent,
    })
    await fake.definitions.get('bridge_login_result')!.execute({
      succeeded: true,
    }, runContext(new AbortController().signal))
    expect(control.result()).toEqual({ succeeded: true })

    await control.cancel()

    expect(cancelAgent).toHaveBeenCalledOnce()
    expect(control.result()).toBeUndefined()
    await expect(fake.definitions.get('bridge_login_result')!.execute({
      succeeded: true,
    }, runContext(new AbortController().signal))).resolves.toEqual({ recorded: true })
    expect(control.result()).toBeUndefined()
    await expect(fake.definitions.get('bridge_login_fill')!.execute({
      platform: 'TAOBAO',
      accountSelector: '#account',
      passwordSelector: '#password',
    }, runContext(new AbortController().signal))).rejects.toMatchObject({ code: 'INVALID_ARGS' })
  })

  it('defaults the browser adapter and cancellation callback without starting a browser', async () => {
    const fake = context()
    const control = await mountLoginTools(fake.ctx, {
      chrome: {
        bridgeSessionId: 'session-1',
        profileDirectory: 'C:\\profiles\\profile',
        cdpEndpoint: 'ws://127.0.0.1:9222/devtools/browser/test',
        process: { pid: 1, executablePath: 'chrome.exe', commandLine: '' },
        close: async () => {},
      },
      profiles: [...PROFILES],
      mountBrowser: async () => {},
    })

    await expect(control.cancel()).resolves.toBeUndefined()
  })

  it('does not invoke the browser adapter for an already-aborted tool call', async () => {
    const fake = context()
    const fill = vi.fn<LoginBrowser['fill']>()
    await mountLoginTools(fake.ctx, {
      chrome: {
        bridgeSessionId: 'session-1',
        profileDirectory: 'C:\\profiles\\profile',
        cdpEndpoint: 'ws://127.0.0.1:9222/devtools/browser/test',
        process: { pid: 1, executablePath: 'chrome.exe', commandLine: '' },
        close: async () => {},
      },
      profiles: [...PROFILES],
      browser: { fill },
      mountBrowser: async () => {},
    })
    const controller = new AbortController()
    controller.abort()

    await expect(fake.definitions.get('bridge_login_fill')!.execute({
      platform: 'TAOBAO',
      accountSelector: '#account',
      passwordSelector: '#password',
    }, runContext(controller.signal))).rejects.toMatchObject({ name: 'AbortError' })
    expect(fill).not.toHaveBeenCalled()
  })
})

describe('CdpLoginBrowser', () => {
  function connection(evaluation: unknown, options: {
    targetUrl?: string
    exception?: boolean
    detachRejects?: boolean
  } = {}) {
    const calls: string[] = []
    const close = vi.fn(async () => {})
    const value: CdpConnection = {
      async call(method) {
        calls.push(method)
        if (method === 'Target.getTargets') {
          return {
            targetInfos: [
              { targetId: 'browser-1', type: 'browser', url: '' },
              {
                targetId: 'page-1',
                type: 'page',
                url: options.targetUrl ?? 'https://example.test/login',
              },
            ],
          }
        }
        if (method === 'Target.attachToTarget') return { sessionId: 'session-1' }
        if (method === 'Runtime.evaluate') {
          return options.exception === true
            ? { exceptionDetails: { text: 'evaluation failed' } }
            : { result: { value: evaluation } }
        }
        if (method === 'Target.detachFromTarget') {
          if (options.detachRejects === true) throw new Error('detach failed')
          return {}
        }
        throw new Error(`unexpected method ${method}`)
      },
      close,
    }
    return { value, calls, close }
  }

  it('fills the active page through CDP and detaches without closing Chrome', async () => {
    const cdp = connection({ status: 'ok', submitted: false })
    const browser = new CdpLoginBrowser(async () => cdp.value)

    await expect(browser.fill(
      'ws://127.0.0.1:9222/devtools/browser/test',
      PROFILES[0],
      { accountSelector: '#account', passwordSelector: '#password' },
      new AbortController().signal,
    )).resolves.toEqual({ filled: true, submitted: false })

    expect(cdp.calls).toEqual([
      'Target.getTargets',
      'Target.attachToTarget',
      'Runtime.evaluate',
      'Target.detachFromTarget',
    ])
    expect(cdp.close).toHaveBeenCalledOnce()
  })

  it('rejects before filling when the active page has a different origin', async () => {
    const cdp = connection({ status: 'wrong-origin' })
    const browser = new CdpLoginBrowser(async () => cdp.value)

    await expect(browser.fill(
      'ws://127.0.0.1:9222/devtools/browser/test',
      PROFILES[0],
      { accountSelector: '#account', passwordSelector: '#password' },
      new AbortController().signal,
    )).rejects.toBeInstanceOf(LoginToolError)
    expect(cdp.close).toHaveBeenCalledOnce()
  })

  it('rejects missing or invalid page targets and evaluation exceptions', async () => {
    for (const targetUrl of ['not-a-url', 'https://elsewhere.test/login']) {
      const cdp = connection({ status: 'ok', submitted: false }, { targetUrl })
      await expect(new CdpLoginBrowser(async () => cdp.value).fill(
        'ws://browser',
        PROFILES[0],
        { accountSelector: '#account', passwordSelector: '#password' },
        new AbortController().signal,
      )).rejects.toMatchObject({ code: 'BRIDGE_LOGIN_PAGE_MISMATCH' })
      expect(cdp.close).toHaveBeenCalledOnce()
    }

    const exception = connection(undefined, { exception: true })
    await expect(new CdpLoginBrowser(async () => exception.value).fill(
      'ws://browser',
      PROFILES[0],
      { accountSelector: '#account', passwordSelector: '#password' },
      new AbortController().signal,
    )).rejects.toMatchObject({ code: 'BRIDGE_LOGIN_CDP_FAILED' })
    expect(exception.close).toHaveBeenCalledOnce()
  })

  it.each([
    ['wrong-origin', 'BRIDGE_LOGIN_PAGE_MISMATCH'],
    ['missing-account', 'BRIDGE_LOGIN_PAGE_UNAVAILABLE'],
    ['missing-password', 'BRIDGE_LOGIN_PAGE_UNAVAILABLE'],
    ['missing-submit', 'BRIDGE_LOGIN_PAGE_UNAVAILABLE'],
    ['selector-error', 'BRIDGE_LOGIN_PAGE_UNAVAILABLE'],
  ] as const)('maps %s to %s', async (status, code) => {
    const cdp = connection({ status })
    await expect(new CdpLoginBrowser(async () => cdp.value).fill(
      'ws://browser',
      PROFILES[0],
      { accountSelector: '#account', passwordSelector: '#password' },
      new AbortController().signal,
    )).rejects.toMatchObject({ code })
  })

  it('continues after detach failure and wraps connection failures without leaking credentials', async () => {
    const cdp = connection({ status: 'ok', submitted: false }, { detachRejects: true })
    await expect(new CdpLoginBrowser(async () => cdp.value).fill(
      'ws://browser',
      PROFILES[0],
      { accountSelector: '#account', passwordSelector: '#password' },
      new AbortController().signal,
    )).resolves.toEqual({ filled: true, submitted: false })
    expect(cdp.close).toHaveBeenCalledOnce()

    await expect(new CdpLoginBrowser(async () => {
      throw new Error('connect failed with secret-password')
    }).fill(
      'ws://browser',
      PROFILES[0],
      { accountSelector: '#account', passwordSelector: '#password' },
      new AbortController().signal,
    )).rejects.toMatchObject({
      code: 'BRIDGE_LOGIN_CDP_FAILED',
      message: 'Chrome CDP credential fill failed',
    })
  })
})
