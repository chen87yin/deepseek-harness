/** Startup synchronization for an enterprise model provider. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-app-boot'
import { appendFileSync, mkdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

/** Services whose readiness this startup row synchronizes. */
export const inject = ['enterpriseModelGateway', 'llm']

/**
 * Start one bounded enterprise model-provider synchronization after profile services mount.
 * @param ctx - Host application context.
 */
export function apply(ctx: Context): void {
  const projectDir = ctx.dshHomePath?.('profiles', 'desktop')
  void awaitEnterpriseModelCatalog(ctx, projectDir === undefined ? {} : { projectDir })
}

interface ModelGatewayStartup {
  refresh(): Promise<void>
}

interface LlmProviderDirectory {
  listProviders(): readonly unknown[]
}

interface RuntimeProvider {
  readonly id: string
}

/** Options for one bounded startup catalog wait. */
export interface EnterpriseModelStartupOptions {
  /** Whether a signed-in Host should synchronize the enterprise model route during startup. */
  readonly expectsProvider?: boolean
  /** Retry delays after a failed projection or a not-yet-registered provider. */
  readonly retryDelaysMs?: readonly number[]
  /** Desktop profile whose diagnostics directory receives the model startup log. */
  readonly projectDir?: string
  /** Injectable diagnostics sink for tests and alternate owners. */
  readonly diagnostics?: ModelStartupDiagnostics
}

/** Append-only diagnostic sink for one Host startup. */
export interface ModelStartupDiagnostics {
  record(event: string, fields?: Readonly<Record<string, unknown>>): void
}

const DEFAULT_RETRY_DELAYS_MS = [100, 200, 400, 800, 1_600, 3_200, 4_000] as const
const ENTERPRISE_PROVIDER_ID = 'enterprise-model-gateway'
const DIAGNOSTIC_FILE = 'desktop-model-startup.jsonl'

function isModelGatewayStartup(value: unknown): value is ModelGatewayStartup {
  return typeof value === 'object'
    && value !== null
    && 'refresh' in value
    && typeof Reflect.get(value, 'refresh') === 'function'
}

function isLlmProviderDirectory(value: unknown): value is LlmProviderDirectory {
  return typeof value === 'object'
    && value !== null
    && 'listProviders' in value
    && typeof Reflect.get(value, 'listProviders') === 'function'
}

function isRuntimeProvider(value: unknown): value is RuntimeProvider {
  return typeof value === 'object'
    && value !== null
    && 'id' in value
    && typeof Reflect.get(value, 'id') === 'string'
}

function isNoEnterpriseSession(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && Reflect.get(error, 'code') === 'NO_SESSION'
}

function hasEnterpriseProvider(llm: LlmProviderDirectory | undefined): boolean {
  return llm?.listProviders().some(provider => isRuntimeProvider(provider)
    && provider.id === ENTERPRISE_PROVIDER_ID) === true
}

function wait(delayMs: number): Promise<void> {
  return delayMs === 0 ? Promise.resolve() : new Promise(resolve => setTimeout(resolve, delayMs))
}

function errorDiagnostic(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) return { value: String(error) }
  const code = 'code' in error ? Reflect.get(error, 'code') : undefined
  return {
    name: error.name,
    ...(typeof code === 'string' ? { code } : {}),
    message: error.message,
    ...(error.stack === undefined ? {} : { stack: error.stack.slice(0, 4_000) }),
  }
}

function fileDiagnostics(projectDir: string): ModelStartupDiagnostics {
  const directory = join(projectDir, 'logs')
  const path = join(directory, DIAGNOSTIC_FILE)
  let failed = false
  return {
    record(event, fields = {}) {
      if (failed) return
      try {
        mkdirSync(directory, { recursive: true, mode: 0o700 })
        appendFileSync(path, `${JSON.stringify({ ts: new Date().toISOString(), event, ...fields })}\n`, { mode: 0o600 })
      } catch (error) {
        failed = true
        console.warn(`desktop host: model startup diagnostics could not be written to ${path}`, error)
      }
    },
  }
}

/**
 * Synchronize a signed-in Host's enterprise model route after it has published its local URL.
 * Cold starts without an account scope return immediately; every other failure remains bounded and nonfatal.
 * @param ctx - settled Host application context.
 * @param options - explicit account expectation and retry delays for tests or alternate hosts.
 * @returns after synchronization succeeds or its bounded retry schedule settles.
 */
export async function awaitEnterpriseModelCatalog(
  ctx: Context,
  options: EnterpriseModelStartupOptions = {},
): Promise<void> {
  const expectsProvider = options.expectsProvider ?? process.env.DSH_ACCOUNT_SCOPE !== undefined
  const diagnostics = options.diagnostics
    ?? (options.projectDir === undefined ? undefined : fileDiagnostics(options.projectDir))
  const runId = randomUUID()
  diagnostics?.record('startup-begin', {
    runId,
    expectsProvider,
    projectDir: options.projectDir,
    accountScopeConfigured: process.env.DSH_ACCOUNT_SCOPE !== undefined,
    issuerConfigured: process.env.DSH_ENTERPRISE_ISSUER !== undefined,
  })
  if (!expectsProvider) return
  const gateway: unknown = ctx.get('enterpriseModelGateway', false)
  const llmValue: unknown = ctx.get('llm', false)
  const llm = isLlmProviderDirectory(llmValue) ? llmValue : undefined
  diagnostics?.record('services', {
    runId,
    gatewayMounted: isModelGatewayStartup(gateway),
    llmMounted: llm !== undefined,
    providers: llm?.listProviders().filter(isRuntimeProvider).map(provider => provider.id) ?? [],
  })
  if (!isModelGatewayStartup(gateway) && llm === undefined) {
    diagnostics?.record('services-missing', { runId })
    return
  }
  let lastError: unknown
  const delays = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS
  for (const [attempt, delay] of delays.entries()) {
    if (hasEnterpriseProvider(llm)) {
      diagnostics?.record('provider-ready', {
        runId,
        attempt,
        providers: llm?.listProviders().filter(isRuntimeProvider).map(provider => provider.id) ?? [],
      })
      return
    }
    diagnostics?.record('refresh-begin', { runId, attempt })
    if (isModelGatewayStartup(gateway)) {
      try {
        await gateway.refresh()
        lastError = undefined
        diagnostics?.record('refresh-resolved', { runId, attempt })
      } catch (error) {
        lastError = error
        diagnostics?.record('refresh-failed', { runId, attempt, error: errorDiagnostic(error) })
      }
      if (hasEnterpriseProvider(llm)) {
        diagnostics?.record('provider-ready', {
          runId,
          attempt,
          providers: llm?.listProviders().filter(isRuntimeProvider).map(provider => provider.id) ?? [],
        })
        return
      }
    }
    await wait(delay)
  }
  diagnostics?.record('startup-timeout', {
    runId,
    lastError: lastError === undefined ? undefined : errorDiagnostic(lastError),
    providers: llm?.listProviders().filter(isRuntimeProvider).map(provider => provider.id) ?? [],
  })
  if (lastError !== undefined && !isNoEnterpriseSession(lastError)) {
    console.warn('desktop host: initial model catalog synchronization failed', lastError)
  } else if (!hasEnterpriseProvider(llm)) {
    console.warn('desktop host: enterprise model provider was not registered before the startup deadline')
  }
}
