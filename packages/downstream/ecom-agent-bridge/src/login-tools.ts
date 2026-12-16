/** Login-Agent tools bound to the bridge-owned Chrome and host-held credentials. */

import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import { HarnessError } from '@deepseek-ai/dsh-error'
import { McpClientHost, Config as McpClientConfig } from '@deepseek-ai/dsh-mcp-client'
import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import { z } from 'zod'
import { LoginCredentials } from './credentials.ts'
import type { OwnedChrome } from './chrome.ts'
import type { BridgeLoginProfile } from './protocol.ts'

type LoginToolErrorCode = 'BRIDGE_LOGIN_CDP_FAILED' | 'BRIDGE_LOGIN_PAGE_MISMATCH' | 'BRIDGE_LOGIN_PAGE_UNAVAILABLE'

/** Safe failure raised by model-callable login tools. */
export class LoginToolError extends HarnessError {
  /**
   * @param code - stable internal tool failure class.
   * @param message - non-secret diagnostic.
   * @param options - preserved transport cause.
   */
  constructor(code: LoginToolErrorCode, message: string, options?: ErrorOptions) {
    super(message, code, options)
  }
}

/** CSS selectors used to fill one login form. */
export interface LoginSelectors {
  /** Account input selector. */
  accountSelector: string
  /** Password input selector. */
  passwordSelector: string
  /** Optional submit control selector. */
  submitSelector?: string
}

/** Result of one host-side credential fill. */
export interface LoginFillResult {
  /** Whether both fields were filled. */
  filled: boolean
  /** Whether the optional submit control was clicked. */
  submitted: boolean
}

/** Host-side browser operation that consumes credentials without returning them. */
export interface LoginBrowser {
  /**
   * Fill one matching login form on the attached Chrome.
   * @param endpoint - browser CDP endpoint owned by the bridge.
   * @param profile - host-held account and password.
   * @param selectors - model-provided form selectors.
   * @param signal - cancellation signal from the tool call.
   * @returns only whether filling and submission occurred.
   */
  fill(
    endpoint: string,
    profile: BridgeLoginProfile,
    selectors: LoginSelectors,
    signal: AbortSignal,
  ): Promise<LoginFillResult>
}

/** One JSON-RPC request over an attached Chrome CDP socket. */
export interface CdpConnection {
  /** Send one CDP command and return its object result. */
  call(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<Record<string, unknown>>
  /** Detach the socket without asking Chrome to close. */
  close(): Promise<void>
}

/** Factory used by the CDP browser adapter. */
export type CdpConnector = (endpoint: string, signal: AbortSignal) => Promise<CdpConnection>

const CdpObjectSchema = z.record(z.string(), z.json())
const CdpResponseSchema = z.object({
  id: z.number(),
  result: CdpObjectSchema.optional(),
  error: z.object({ message: z.string() }).optional(),
})

/** One-shot Chrome CDP WebSocket connection used by login credential filling. */
export class WebSocketCdpConnection implements CdpConnection {
  private readonly opened = Promise.withResolvers<void>()
  private readonly pending = new Map<number, PromiseWithResolvers<Record<string, unknown>>>()
  private nextId = 1
  private closing = false
  private readonly onAbort = (): void => {
    const failure = new LoginToolError('BRIDGE_LOGIN_CDP_FAILED', 'Chrome CDP operation was cancelled')
    this.rejectAll(failure)
  }

  private constructor(private readonly socket: WebSocket, private readonly signal: AbortSignal) {
    socket.addEventListener('open', () => {
      this.opened.resolve()
    })
    socket.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') return
      let raw: unknown
      try {
        raw = JSON.parse(event.data)
      } catch (_invalidJson) {
        return
      }
      const parsed = CdpResponseSchema.safeParse(raw)
      if (!parsed.success) return
      const pending = this.pending.get(parsed.data.id)
      if (pending === undefined) return
      this.pending.delete(parsed.data.id)
      if (parsed.data.error !== undefined) {
        pending.reject(new LoginToolError('BRIDGE_LOGIN_CDP_FAILED', 'Chrome rejected a CDP command'))
      } else {
        pending.resolve(parsed.data.result ?? {})
      }
    })
    socket.addEventListener('error', () => {
      const failure = new LoginToolError('BRIDGE_LOGIN_CDP_FAILED', 'Chrome CDP connection failed')
      if (!this.closing) {
        this.opened.reject(failure)
        this.rejectAll(failure)
      }
    })
    socket.addEventListener('close', () => {
      if (this.closing) return
      const failure = new LoginToolError('BRIDGE_LOGIN_CDP_FAILED', 'Chrome CDP connection closed unexpectedly')
      this.opened.reject(failure)
      this.rejectAll(failure)
    })
    signal.addEventListener('abort', this.onAbort, { once: true })
  }

  /**
   * Open a CDP WebSocket and wait for its handshake.
   * @param endpoint - browser-level DevTools WebSocket URL.
   * @param signal - caller cancellation signal.
   * @returns the open CDP connection.
   */
  static async connect(endpoint: string, signal: AbortSignal): Promise<CdpConnection> {
    signal.throwIfAborted()
    const connection = new WebSocketCdpConnection(new WebSocket(endpoint), signal)
    await connection.opened.promise
    return connection
  }

  /**
   * Send one CDP command and await its response object.
   * @param method - CDP method name.
   * @param params - command parameters.
   * @param sessionId - optional flattened target-session id.
   * @returns the command result object.
   */
  async call(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> {
    if (this.closing) throw new LoginToolError('BRIDGE_LOGIN_CDP_FAILED', 'Chrome CDP connection is closed')
    const id = this.nextId++
    const pending = Promise.withResolvers<Record<string, unknown>>()
    this.pending.set(id, pending)
    this.socket.send(JSON.stringify({
      id,
      method,
      params,
      ...sessionId === undefined ? {} : { sessionId },
    }))
    return pending.promise
  }

  /** Detach the WebSocket without asking Chrome to close. */
  close(): Promise<void> {
    if (this.closing) return Promise.resolve()
    this.closing = true
    this.signal.removeEventListener('abort', this.onAbort)
    this.rejectAll(new LoginToolError('BRIDGE_LOGIN_CDP_FAILED', 'Chrome CDP connection closed'))
    this.socket.close()
    return Promise.resolve()
  }

  private rejectAll(error: LoginToolError): void {
    for (const pending of this.pending.values()) pending.reject(error)
    this.pending.clear()
  }
}

const TargetsSchema = z.object({
  targetInfos: z.array(z.object({
    targetId: z.string().min(1),
    type: z.string(),
    url: z.string().default(''),
  })),
})
const AttachSchema = z.object({ sessionId: z.string().min(1) })
const EvaluateResponseSchema = z.object({
  result: z.object({ value: z.record(z.string(), z.json()).optional() }).optional(),
  exceptionDetails: z.object({ text: z.string().optional() }).optional(),
})
const FillEvaluationSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), submitted: z.boolean() }),
  z.object({ status: z.literal('wrong-origin') }),
  z.object({ status: z.literal('missing-account') }),
  z.object({ status: z.literal('missing-password') }),
  z.object({ status: z.literal('missing-submit') }),
  z.object({ status: z.literal('selector-error') }),
])

function javascriptString(value: string): string {
  return JSON.stringify(value)
}

function fillExpression(
  expectedOrigin: string,
  profile: BridgeLoginProfile,
  selectors: LoginSelectors,
): string {
  const submitSelector = selectors.submitSelector === undefined ? 'null' : javascriptString(selectors.submitSelector)
  return `(() => {
    if (location.origin !== ${javascriptString(expectedOrigin)}) return { status: 'wrong-origin' };
    try {
      const account = document.querySelector(${javascriptString(selectors.accountSelector)});
      const password = document.querySelector(${javascriptString(selectors.passwordSelector)});
      if (!account || !('value' in account)) return { status: 'missing-account' };
      if (!password || !('value' in password)) return { status: 'missing-password' };
      const setValue = (element, value) => {
        const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value');
        if (descriptor && descriptor.set) descriptor.set.call(element, value);
        else element.value = value;
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
      };
      setValue(account, ${javascriptString(profile.loginAccount)});
      setValue(password, ${javascriptString(profile.loginPassword)});
      const submitSelector = ${submitSelector};
      if (submitSelector !== null) {
        const submit = document.querySelector(submitSelector);
        if (!submit) return { status: 'missing-submit' };
        submit.click();
        return { status: 'ok', submitted: true };
      }
      return { status: 'ok', submitted: false };
    } catch (_selectorFailed) {
      return { status: 'selector-error' };
    }
  })()`
}

/** CDP-backed form filler that never returns account or password values. */
export class CdpLoginBrowser implements LoginBrowser {
  /** @param connect - CDP connection factory; production uses the attached browser endpoint. */
  constructor(private readonly connect: CdpConnector = (endpoint, signal) =>
    WebSocketCdpConnection.connect(endpoint, signal)) {}

  async fill(
    endpoint: string,
    profile: BridgeLoginProfile,
    selectors: LoginSelectors,
    signal: AbortSignal,
  ): Promise<LoginFillResult> {
    const expectedOrigin = new URL(profile.loginUrl).origin
    let connection: CdpConnection | undefined
    let sessionId: string | undefined
    try {
      connection = await this.connect(endpoint, signal)
      const targets = TargetsSchema.parse(await connection.call('Target.getTargets'))
      const target = targets.targetInfos.find((candidate) => {
        if (candidate.type !== 'page') return false
        try {
          return new URL(candidate.url).origin === expectedOrigin
        } catch (_invalidTargetUrl) {
          return false
        }
      })
      if (target === undefined) {
        throw new LoginToolError('BRIDGE_LOGIN_PAGE_MISMATCH', 'No Chrome page matches the configured login origin')
      }
      const attached = AttachSchema.parse(await connection.call('Target.attachToTarget', {
        targetId: target.targetId,
        flatten: true,
      }))
      sessionId = attached.sessionId
      const evaluated = EvaluateResponseSchema.parse(await connection.call('Runtime.evaluate', {
        expression: fillExpression(expectedOrigin, profile, selectors),
        returnByValue: true,
        awaitPromise: true,
      }, sessionId))
      if (evaluated.exceptionDetails !== undefined) {
        throw new LoginToolError('BRIDGE_LOGIN_CDP_FAILED', 'Chrome could not evaluate the login form operation')
      }
      const outcome = FillEvaluationSchema.parse(evaluated.result?.value)
      if (outcome.status !== 'ok') {
        const message = outcome.status === 'wrong-origin'
          ? 'The active page changed from the configured login origin'
          : `The login form did not satisfy the ${outcome.status.replace('-', ' ')} check`
        throw new LoginToolError(
          outcome.status === 'wrong-origin' ? 'BRIDGE_LOGIN_PAGE_MISMATCH' : 'BRIDGE_LOGIN_PAGE_UNAVAILABLE',
          message,
        )
      }
      return { filled: true, submitted: outcome.submitted }
    } catch (error) {
      if (error instanceof LoginToolError) throw error
      throw new LoginToolError('BRIDGE_LOGIN_CDP_FAILED', 'Chrome CDP credential fill failed', { cause: error })
    } finally {
      if (connection !== undefined && sessionId !== undefined) {
        try {
          await connection.call('Target.detachFromTarget', { sessionId })
        } catch (_detachFailed) {
          // Closing the connection still detaches this one-shot CDP session.
        }
      }
      await connection?.close()
    }
  }
}

/** Result recorded by the login skill before its Agent becomes idle. */
export interface LoginOperationResult {
  /** Whether the skill verified platform login. */
  succeeded: boolean
}

/** Host control retained for one mounted login Agent. */
export interface LoginOperationControl {
  /** Read the structured result recorded by the login skill, if any. */
  result(): LoginOperationResult | undefined
  /** Clear credentials and request cancellation of the current login Agent. */
  cancel(): Promise<void>
  /** Drop every host-held credential reference. */
  clearCredentials(): void
}

/** Optional adapters used by tests or alternate browser providers. */
export interface MountLoginToolsOptions {
  /** Bridge-owned Chrome whose endpoint the browser tools may control. */
  chrome: OwnedChrome
  /** Validated caller login profiles held only in Host memory. */
  profiles: readonly BridgeLoginProfile[]
  /** Optional browser fill adapter; production uses {@link CdpLoginBrowser}. */
  browser?: LoginBrowser
  /** Optional MCP mount adapter; production attaches Playwright MCP to the exact endpoint. */
  mountBrowser?: (agentCtx: Context, endpoint: string, cwd: string) => Promise<void>
  /** Request cancellation of the temporary login Agent. */
  cancelAgent?: () => Promise<void>
}

/**
 * Mount the pinned Playwright MCP server in one Agent scope against the exact attached endpoint.
 * @param agentCtx - unpublished login Agent scope.
 * @param endpoint - Bridge-owned browser CDP endpoint.
 * @param cwd - empty Bridge-owned workspace that bounds MCP file access.
 */
export async function mountPlaywrightBrowser(agentCtx: Context, endpoint: string, cwd: string): Promise<void> {
  await mkdir(cwd, { recursive: true })
  const cli = join(dirname(fileURLToPath(import.meta.resolve('@playwright/mcp/package.json'))), 'cli.js')
  const env = Object.fromEntries(Object.keys(process.env)
    .filter(key => key.toUpperCase().startsWith('PLAYWRIGHT_MCP_'))
    .map(key => [key, '']))
  const host = new McpClientHost(agentCtx.isolate('mcpClientHost'))
  const instance = host.mount(McpClientConfig({
    transport: 'stdio',
    serverName: 'playwright-mcp',
    command: process.execPath,
    args: [cli, '--browser', 'chromium', '--cdp-endpoint', endpoint],
    env,
    cwd,
    failOnStartupError: true,
    reconnect: { enabled: false },
  }))
  try {
    await instance.ready
  } catch (error) {
    await instance.dispose()
    throw error
  }
  agentCtx.effect(() => () => instance.dispose())
}

/**
 * Replace inherited tools with the attached browser, host credential fill, and result tools.
 * @param agentCtx - unpublished login Agent scope.
 * @param options - Chrome binding, credentials, and optional adapters.
 * @returns control used by the bridge runtime to inspect and cancel login.
 */
export async function mountLoginTools(
  agentCtx: Context,
  options: MountLoginToolsOptions,
): Promise<LoginOperationControl> {
  const credentials = new LoginCredentials(options.profiles)
  const browser = options.browser ?? new CdpLoginBrowser()
  let outcome: LoginOperationResult | undefined
  let cancelled = false

  agentCtx.tools.setRoot(new NativeToolRegistry())
  agentCtx.tools.register(defineTool({
    name: 'bridge_login_fill',
    description: 'Fill the current platform login form with bridge-held credentials and optionally submit it.',
    parameters: {
      platform: { type: 'string', required: true, description: 'Platform key from the login request.' },
      accountSelector: { type: 'string', required: true, description: 'CSS selector for the account input.' },
      passwordSelector: { type: 'string', required: true, description: 'CSS selector for the password input.' },
      submitSelector: { type: 'string', description: 'Optional CSS selector for the submit control.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          filled: { type: 'boolean', required: true },
          submitted: { type: 'boolean', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(args, exec) {
      const profile = credentials.get(args.platform)
      if (profile === undefined || cancelled) throw new ToolArgsError([`unknown platform "${args.platform}"`])
      exec.signal.throwIfAborted()
      return browser.fill(options.chrome.cdpEndpoint, profile, {
        accountSelector: args.accountSelector,
        passwordSelector: args.passwordSelector,
        ...args.submitSelector === undefined ? {} : { submitSelector: args.submitSelector },
      }, exec.signal)
    },
  }))
  agentCtx.tools.register(defineTool({
    name: 'bridge_login_result',
    description: 'Record whether the requested platform login was verified.',
    parameters: {
      succeeded: { type: 'boolean', required: true, description: 'Whether login verification succeeded.' },
      reason: { type: 'string', description: 'Short non-secret diagnostic.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { recorded: { type: 'boolean', required: true } },
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    execute(args) {
      if (!cancelled) outcome = { succeeded: args.succeeded }
      return Promise.resolve({ recorded: true })
    },
  }))
  await (options.mountBrowser ?? mountPlaywrightBrowser)(
    agentCtx,
    options.chrome.cdpEndpoint,
    join(dirname(options.chrome.profileDirectory), 'login-workspace'),
  )

  const clearCredentials = (): void => {
    credentials.clear()
  }
  return {
    result: () => outcome === undefined || cancelled ? undefined : { ...outcome },
    clearCredentials,
    async cancel() {
      cancelled = true
      outcome = undefined
      clearCredentials()
      await options.cancelAgent?.()
    },
  }
}
