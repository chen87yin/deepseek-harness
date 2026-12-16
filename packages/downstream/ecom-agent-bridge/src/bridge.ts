/** Stateful orchestration of the five public bridge methods. */

import type { Context } from '@deepseek-ai/cordis'
import type { BridgeConfig } from './config.ts'
import { BridgeError } from './error.ts'
import type {
  BridgeAgentRunner,
  SkillRunRequest,
  SkillRunResult,
} from './agent-runtime.ts'
import { collectArtifacts, validateWorkspaceInputs } from './artifacts.ts'
import type { ChromeManager, OwnedChrome } from './chrome.ts'
import type {
  LoginOperationControl,
  LoginOperationResult,
  MountLoginToolsOptions,
} from './login-tools.ts'
import { mountLoginTools } from './login-tools.ts'
import {
  beginCloseBrowser,
  beginLogin,
  beginReport,
  failLoginBeforeBrowser,
  finishCloseBrowser,
  finishReport,
  finishSuccessfulLogin,
  idleBridgeSession,
  type ActiveOperation,
  type BridgeSessionState,
} from './session-state.ts'
import { containedPath, sameWindowsPath } from './paths.ts'
import { prepareReportWorkspace, mountReportTools } from './report-tools.ts'
import type { TemplateRecord } from './template.ts'
import type {
  BridgeCloseBrowserParamsSchema,
  BridgeCloseBrowserResult,
  BridgeGenerateReportParamsSchema,
  BridgeGenerateReportResult,
  BridgeLoginPlatformParamsSchema,
  BridgeLoginPlatformResult,
  BridgeMethodResult,
  BridgeRequest,
  BridgeSyncChromeTemplateParamsSchema,
  BridgeSyncChromeTemplateResult,
} from './protocol.ts'
import type { z } from 'zod'

type SyncParams = z.infer<typeof BridgeSyncChromeTemplateParamsSchema>
type LoginParams = z.infer<typeof BridgeLoginPlatformParamsSchema>
type CloseParams = z.infer<typeof BridgeCloseBrowserParamsSchema>
type ReportParams = z.infer<typeof BridgeGenerateReportParamsSchema>

/** Template operations consumed by the runtime. */
export interface TemplateCatalogPort {
  /** Apply a caller-reported state and retain a valid ready template. */
  sync(request: SyncParams): Promise<BridgeSyncChromeTemplateResult>
  /** Return the current validated template or reject with TEMPLATE_NOT_READY. */
  requireReady(): TemplateRecord
}

/** Chrome operations consumed by the runtime. */
export type ChromeManagerPort = Pick<ChromeManager, 'endAllChrome' | 'cleanupResiduals' | 'createSession' | 'closeSession'>

/** Inputs used to construct the local bridge state owner. */
export interface BridgeRuntimeDependencies {
  /** Validated deployment configuration. */
  config: BridgeConfig
  /** Synchronized template state. */
  templates: TemplateCatalogPort
  /** Bridge-owned Chrome and profile operations. */
  chrome: ChromeManagerPort
  /** One-shot DSH Agent runner. */
  agentRunner: BridgeAgentRunner
  /** Optional login tool mount override for tests. */
  mountLoginTools?: (agentCtx: Context, options: MountLoginToolsOptions) => Promise<LoginOperationControl>
  /** Optional report tool mount override for tests. */
  mountReportTools?: (agentCtx: Context, workspace: string) => void
  /** Optional input validation override for tests. */
  validateWorkspaceInputs?: (workspace: string) => Promise<void>
  /** Optional output reset override for tests. */
  prepareReportWorkspace?: (workspace: string) => Promise<void>
  /** Optional artifact collector override for tests. */
  collectArtifacts?: (workspace: string) => Promise<BridgeGenerateReportResult['artifacts']>
}

function failure(code: ConstructorParameters<typeof BridgeError>[0], cause: unknown): BridgeError {
  return cause instanceof BridgeError && cause.code === code
    ? cause
    : new BridgeError(code, cause === undefined ? undefined : { cause })
}

function throwIfAborted(signal: AbortSignal, code: 'LOGIN_CANCELLED' | 'REPORT_CANCELLED'): void {
  if (signal.aborted) throw new BridgeError(code)
}

function loginMessage(profiles: LoginParams['loginProfiles']): string {
  return [
    'Complete and verify the requested platform logins using the configured skill.',
    JSON.stringify(profiles.map(({ platform, loginUrl, loginAccount }) => ({
      platform,
      loginUrl,
      loginAccount,
    }))),
    'Use bridge_login_fill for credentials and call bridge_login_result with the verified outcome.',
  ].join('\n')
}

/** Owns the single external bridge session, its browser, and its current operation. */
export class BridgeRuntime {
  private state: BridgeSessionState = idleBridgeSession()
  private browser: OwnedChrome | undefined
  private activeOperation: ActiveOperation | undefined
  private disposed = false

  /** @param dependencies - configured adapters and bridge-owned resources. */
  constructor(private readonly dependencies: BridgeRuntimeDependencies) {}

  /**
   * Tell the template catalog whether a candidate directory is the currently owned profile.
   * @param candidate - canonical candidate directory.
   * @returns whether it is the bridge's current copied profile.
   */
  isSessionProfile(candidate: string): boolean {
    return this.browser !== undefined && sameWindowsPath(candidate, this.browser.profileDirectory)
  }

  /**
   * Dispatch one already validated protocol request.
   * @param request - strict local protocol request.
   * @returns the method-specific public result.
   */
  async invoke(request: BridgeRequest): Promise<BridgeMethodResult[keyof BridgeMethodResult]> {
    switch (request.method) {
      case 'bridge.syncChromeTemplate':
        return this.syncChromeTemplate(request.params)
      case 'bridge.loginPlatform':
        return this.loginPlatform(request.params)
      case 'bridge.closeBrowser':
        return this.closeBrowser(request.params)
      case 'bridge.generateReport':
        return this.generateReport(request.params)
      case 'bridge.cancelOperation':
        return this.cancelOperation(request.params)
    }
  }

  /**
   * Apply synchronized template metadata without copying or modifying the template.
   * @param params - caller template description.
   * @returns the accepted public state.
   */
  async syncChromeTemplate(params: SyncParams): Promise<BridgeSyncChromeTemplateResult> {
    this.assertAvailable()
    return this.dependencies.templates.sync(params)
  }

  /**
   * Close all local Chrome, launch one Bridge-owned session browser, and run the configured login skill.
   * @param params - session id and platform credentials.
   * @returns success while retaining the browser for the caller's next action.
   */
  async loginPlatform(params: LoginParams): Promise<BridgeLoginPlatformResult> {
    this.assertAvailable()
    const template = this.dependencies.templates.requireReady()
    this.state = beginLogin(this.state, params.bridgeSessionId)

    const cancellation = new AbortController()
    const settled = Promise.withResolvers<void>()
    let loginControl: LoginOperationControl | undefined
    let browserOwned = false
    const operation: ActiveOperation = {
      kind: 'login',
      bridgeSessionId: params.bridgeSessionId,
      cancel: async () => {
        cancellation.abort()
        await loginControl?.cancel()
        await settled.promise
      },
    }
    this.activeOperation = operation

    try {
      await this.dependencies.chrome.endAllChrome()
      throwIfAborted(cancellation.signal, 'LOGIN_CANCELLED')
      await this.dependencies.chrome.cleanupResiduals()
      throwIfAborted(cancellation.signal, 'LOGIN_CANCELLED')
      throwIfAborted(cancellation.signal, 'LOGIN_CANCELLED')
      const chrome = await this.dependencies.chrome.createSession(
        template.templateDirectory,
        params.bridgeSessionId,
      )
      this.browser = chrome
      browserOwned = true
      throwIfAborted(cancellation.signal, 'LOGIN_CANCELLED')

      const mount = this.dependencies.mountLoginTools ?? mountLoginTools
      const run = await this.dependencies.agentRunner.run({
        kind: 'login',
        bridgeSessionId: params.bridgeSessionId,
        cwd: this.dependencies.config.templateRoot,
        skillName: this.dependencies.config.loginSkillName,
        message: loginMessage(params.loginProfiles),
        signal: cancellation.signal,
        setup: async (agentCtx) => {
          loginControl = await mount(agentCtx, {
            chrome,
            profiles: params.loginProfiles,
            cancelAgent: async () => {
              cancellation.abort()
            },
          })
        },
        accept: () => {
          const outcome: LoginOperationResult | undefined = loginControl?.result()
          if (outcome?.succeeded !== true) throw new BridgeError('LOGIN_FAILED')
          return true
        },
      })

      if (cancellation.signal.aborted || run.status === 'cancelled') throw new BridgeError('LOGIN_CANCELLED')
      if (run.status === 'failed') throw failure('LOGIN_FAILED', run.error)
      throwIfAborted(cancellation.signal, 'LOGIN_CANCELLED')
      this.state = finishSuccessfulLogin(this.state, params.bridgeSessionId)
      return { loginSucceeded: true, browserKeptOpen: true }
    } catch (error) {
      if (this.state.phase === 'login-running') {
        this.state = browserOwned
          ? finishSuccessfulLogin(this.state, params.bridgeSessionId, false)
          : failLoginBeforeBrowser(this.state, params.bridgeSessionId)
      }
      if (error instanceof BridgeError
        && (error.code === 'CHROME_CLOSE_FAILED'
          || error.code === 'CHROME_LAUNCH_FAILED'
          || error.code === 'PROFILE_CLEANUP_FAILED'
          || error.code === 'LOGIN_FAILED'
          || error.code === 'LOGIN_CANCELLED')) {
        throw error
      }
      throw cancellation.signal.aborted
        ? new BridgeError('LOGIN_CANCELLED', { cause: error })
        : failure('LOGIN_FAILED', error)
    } finally {
      loginControl?.clearCredentials()
      this.activeOperation = undefined
      settled.resolve()
    }
  }

  /**
   * Close the exact browser owned by an interaction and remove its profile.
   * @param params - owning session id and close reason.
   * @returns success only after process exit and profile deletion.
   */
  async closeBrowser(params: CloseParams): Promise<BridgeCloseBrowserResult> {
    this.assertAvailable()
    if (this.browser === undefined || this.browser.bridgeSessionId !== params.bridgeSessionId) {
      throw new BridgeError('BRIDGE_SESSION_BUSY')
    }
    const previous = this.state
    this.state = beginCloseBrowser(this.state, params.bridgeSessionId)
    try {
      await this.dependencies.chrome.closeSession(this.browser)
      this.browser = undefined
      this.state = finishCloseBrowser(this.state, params.bridgeSessionId)
      return { closed: true, profileRemoved: true }
    } catch (error) {
      this.state = previous
      throw error
    }
  }

  /**
   * Run the configured report skill in one confined Agent and return validated artifact metadata.
   * @param params - interaction id and caller workspace.
   * @returns the three fixed artifacts.
   */
  async generateReport(params: ReportParams): Promise<BridgeGenerateReportResult> {
    this.assertAvailable()
    this.state = beginReport(this.state, params.bridgeSessionId)
    const cancellation = new AbortController()
    const settled = Promise.withResolvers<void>()
    this.activeOperation = {
      kind: 'report',
      bridgeSessionId: params.bridgeSessionId,
      cancel: async () => {
        cancellation.abort()
        await settled.promise
      },
    }

    try {
      let workspace: string
      try {
        workspace = await containedPath(
          this.dependencies.config.workspaceRoot,
          params.workspaceDirectory,
          'directory',
        )
      } catch (error) {
        throw new BridgeError('INVALID_WORKSPACE', { cause: error })
      }
      await (this.dependencies.validateWorkspaceInputs ?? validateWorkspaceInputs)(workspace)
      throwIfAborted(cancellation.signal, 'REPORT_CANCELLED')
      await (this.dependencies.prepareReportWorkspace ?? prepareReportWorkspace)(workspace)
      throwIfAborted(cancellation.signal, 'REPORT_CANCELLED')

      const mount = this.dependencies.mountReportTools ?? mountReportTools
      const run = await this.dependencies.agentRunner.run({
        kind: 'report',
        bridgeSessionId: params.bridgeSessionId,
        cwd: workspace,
        skillName: this.dependencies.config.reportSkillName,
        message: 'Generate report.html, data.md, and data.json in output/ from this workspace.',
        signal: cancellation.signal,
        setup: (agentCtx) => {
          mount(agentCtx, workspace)
        },
      })

      if (cancellation.signal.aborted || run.status === 'cancelled') throw new BridgeError('REPORT_CANCELLED')
      if (run.status === 'failed') throw failure('REPORT_GENERATION_FAILED', run.error)
      throwIfAborted(cancellation.signal, 'REPORT_CANCELLED')
      const artifacts = await (this.dependencies.collectArtifacts ?? collectArtifacts)(workspace)
      throwIfAborted(cancellation.signal, 'REPORT_CANCELLED')
      return { artifacts }
    } catch (error) {
      if (error instanceof BridgeError
        && (error.code === 'INVALID_WORKSPACE'
          || error.code === 'REPORT_GENERATION_FAILED'
          || error.code === 'REPORT_CANCELLED')) {
        throw error
      }
      throw cancellation.signal.aborted
        ? new BridgeError('REPORT_CANCELLED', { cause: error })
        : failure('REPORT_GENERATION_FAILED', error)
    } finally {
      this.state = finishReport(this.state, params.bridgeSessionId)
      this.activeOperation = undefined
      settled.resolve()
    }
  }

  /**
   * Cancel the currently running login or report when the id and target match.
   * @param params - requesting id and operation target.
   * @returns whether a matching operation was cancelled.
   */
  async cancelOperation(params: {
    bridgeSessionId: string
    target: 'login' | 'report'
    reason: string
  }): Promise<{ cancelled: boolean }> {
    const operation = this.activeOperation
    if (operation === undefined
      || operation.bridgeSessionId !== params.bridgeSessionId
      || operation.kind !== params.target) {
      return { cancelled: false }
    }
    await operation.cancel()
    return { cancelled: true }
  }

  /** Cancel in-flight work and close any browser still owned by the plugin. */
  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    let firstError: unknown
    if (this.activeOperation !== undefined) {
      try {
        await this.activeOperation.cancel()
      } catch (error) {
        firstError = error
      }
    }
    if (this.browser !== undefined) {
      try {
        await this.dependencies.chrome.closeSession(this.browser)
        this.browser = undefined
        this.state = idleBridgeSession()
      } catch (error) {
        firstError ??= error
      }
    }
    if (firstError !== undefined) throw firstError
  }

  private assertAvailable(): void {
    if (this.disposed) throw new BridgeError('BRIDGE_SESSION_BUSY')
  }
}

/**
 * Build the production agent-runner adapter over DSH Agent and Skill services.
 * @param run - one-shot skill execution function.
 * @returns a stable runner boundary consumed by {@link BridgeRuntime}.
 */
export function createBridgeAgentRunner(
  run: <T>(request: SkillRunRequest<T>) => Promise<SkillRunResult<T>>,
): BridgeAgentRunner {
  return {
    run(request) {
      return run(request)
    },
  }
}
