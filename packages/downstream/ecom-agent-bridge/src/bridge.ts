/** Stateful orchestration of the six public bridge methods. */

import type { Context } from '@deepseek-ai/cordis'
import type { BridgeConfig } from './config.ts'
import { BridgeError } from './error.ts'
import type {
  BridgeAgentRunner,
  SkillRunRequest,
  SkillRunResult,
} from './agent-runtime.ts'
import type { ChromeManager, OwnedChrome } from './chrome.ts'
import type {
  LoginOperationControl,
  LoginOperationResult,
  MountLoginToolsOptions,
} from './login-tools.ts'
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
import type { TemplateRecord } from './template.ts'
import type {
  BridgeCloseBrowserParamsSchema,
  BridgeCloseBrowserResult,
  BridgeGenerateReportParamsSchema,
  BridgeGenerateReportResult,
  BridgeLoginPlatformParamsSchema,
  BridgeLoginPlatformResult,
  BridgeMethodResult,
  BridgeResetSessionResult,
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
  /** Mount the operation's scoped login tools. */
  mountLoginTools: (agentCtx: Context, options: MountLoginToolsOptions) => Promise<LoginOperationControl>
  /** Mount the operation's workspace-confined report tools. */
  mountReportTools: (agentCtx: Context, workspace: string) => void
  /** Validate caller-provided report inputs. */
  validateWorkspaceInputs: (workspace: string) => Promise<void>
  /** Reset the output directory before report generation. */
  prepareReportWorkspace: (workspace: string) => Promise<void>
  /** Validate and describe report artifacts. */
  collectArtifacts: (workspace: string) => Promise<BridgeGenerateReportResult['artifacts']>
}

function failure(code: ConstructorParameters<typeof BridgeError>[0], cause: unknown): BridgeError {
  if (cause instanceof BridgeError && cause.code === code) return cause
  return new BridgeError(code, cause === undefined ? undefined : { cause })
}

function throwIfAborted(signal: AbortSignal, code: 'LOGIN_CANCELLED' | 'REPORT_CANCELLED'): void {
  if (signal.aborted) throw new BridgeError(code)
}

function loginMessage(profiles: LoginParams['loginProfiles']): string {
  return [
    'Complete and verify the requested platform logins using the configured login skill and CUA only.',
    'The Bridge already started the only Chrome. Call cua.listApps(), select the sole running Chrome, and pass its id to cua.getApp with profile.requireRunningChrome = true.',
    'Never call cua.getApp on an isRunning:false entry or launch another Chrome; if no running Chrome is returned, report failure with bridge_login_result.',
    'Do not use Playwright MCP, browser DevTools, or CDP.',
    JSON.stringify(profiles.map(({ platform, loginUrl, loginAccount, loginPassword }) => ({
      platform,
      loginUrl,
      loginAccount,
      loginPassword,
    }))),
    'Call bridge_login_result with the verified outcome.',
  ].join('\n')
}

/** Owns the single external bridge session, its browser, and its current operation. */
export class BridgeRuntime {
  private state: BridgeSessionState = idleBridgeSession()
  private browser: OwnedChrome | undefined
  private activeOperation: ActiveOperation | undefined
  private resetting: Promise<BridgeResetSessionResult> | undefined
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
      case 'bridge.resetSession':
        return this.resetSession()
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
        try {
          await loginControl?.cancel()
        } finally {
          await settled.promise
        }
      },
    }
    this.activeOperation = operation

    try {
      await this.dependencies.chrome.endAllChrome()
      throwIfAborted(cancellation.signal, 'LOGIN_CANCELLED')
      await this.dependencies.chrome.cleanupResiduals()
      throwIfAborted(cancellation.signal, 'LOGIN_CANCELLED')
      const chrome = await this.dependencies.chrome.createSession(
        template.templateDirectory,
        params.bridgeSessionId,
      )
      this.browser = chrome
      browserOwned = true
      throwIfAborted(cancellation.signal, 'LOGIN_CANCELLED')

      const run = await this.dependencies.agentRunner.run({
        kind: 'login',
        bridgeSessionId: params.bridgeSessionId,
        cwd: this.dependencies.config.templateRoot,
        skillName: this.dependencies.config.loginSkillName,
        message: loginMessage(params.loginProfiles),
        signal: cancellation.signal,
        setup: async (agentCtx) => {
          loginControl = await this.dependencies.mountLoginTools(agentCtx, {
            cancelAgent: () => {
              cancellation.abort()
              return Promise.resolve()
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
      this.state = browserOwned
        ? finishSuccessfulLogin(this.state, params.bridgeSessionId, false)
        : failLoginBeforeBrowser(this.state, params.bridgeSessionId)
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
      this.activeOperation = undefined
      settled.resolve()
    }
  }

  /**
   * Close the exact browser owned by an interaction and remove its profile.
   * @param params - owning session id and close reason.
   * @returns success only after process exit and profile deletion.
   * @throws {BridgeError} NO_ACTIVE_BROWSER when this id owns no browser, or BRIDGE_SESSION_BUSY
   * when another interaction or non-concurrent operation occupies the bridge.
   */
  async closeBrowser(params: CloseParams): Promise<BridgeCloseBrowserResult> {
    this.assertAvailable()
    const previous = this.state
    this.state = beginCloseBrowser(this.state, params.bridgeSessionId)
    try {
      const browser = this.browser
      /* v8 ignore next -- browser-open always retains the matching owned browser. */
      if (browser === undefined || browser.bridgeSessionId !== params.bridgeSessionId) {
        throw new BridgeError('BRIDGE_SESSION_BUSY')
      }
      await this.dependencies.chrome.closeSession(browser)
      this.browser = undefined
      this.state = finishCloseBrowser(this.state, params.bridgeSessionId, params.reason)
      return { closed: true, profileRemoved: true }
    } catch (error) {
      this.state = previous
      throw error
    }
  }

  /**
   * Run the requested report skill in one confined Agent and return validated artifact metadata.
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
      await this.dependencies.validateWorkspaceInputs(workspace)
      throwIfAborted(cancellation.signal, 'REPORT_CANCELLED')
      await this.dependencies.prepareReportWorkspace(workspace)
      throwIfAborted(cancellation.signal, 'REPORT_CANCELLED')

      const run = await this.dependencies.agentRunner.run({
        kind: 'report',
        bridgeSessionId: params.bridgeSessionId,
        cwd: workspace,
        skillName: params.skillName,
        message: [
          'Analyze this report workspace with the requested report skill and generate output/report.html, output/data.md, and output/data.json.',
          `Shop name: ${params.shopName}`,
          'Generate all three artifacts from one model in one build pass before verification.',
          'input.json is report configuration, not business data.',
          'parameters.json contains the requested parameter values such as date_period.',
          'Modules are listed in input.json.modules; each module output is modules/<id>.json with structure { ok, matched, data: rows }.',
          'Read parameters.json and every listed module file. Skip modules whose data array is empty and analyze the remaining modules.',
          'If every module data array is empty, still generate an empty report successfully.',
          'After all three artifacts exist, follow the verification procedure named by the requested report skill.',
          'Run only verification commands named by that skill and do not search for or invent a separate verifier.',
          'If the skill states that its build command performs verification, stop after that command succeeds.',
          'Do not use CUA or manually launch or inspect a browser, take screenshots, or use browser DevTools for report verification; when browser checks are required, run only a verification command named by the requested skill.',
          'Fix only failures reported by the named verification procedure and rerun it. A passing self-check or verification run is the stop condition.',
        ].join('\n'),
        signal: cancellation.signal,
        setup: (agentCtx) => {
          this.dependencies.mountReportTools(agentCtx, workspace)
        },
      })

      if (cancellation.signal.aborted || run.status === 'cancelled') throw new BridgeError('REPORT_CANCELLED')
      if (run.status === 'failed') throw failure('REPORT_GENERATION_FAILED', run.error)
      throwIfAborted(cancellation.signal, 'REPORT_CANCELLED')
      const artifacts = await this.dependencies.collectArtifacts(workspace)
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
    this.assertAvailable()
    const operation = this.activeOperation
    if (operation === undefined
      || operation.bridgeSessionId !== params.bridgeSessionId
      || operation.kind !== params.target) {
      return { cancelled: false }
    }
    await operation.cancel()
    return { cancelled: true }
  }

  /**
   * Cancel active work, close the Bridge-owned browser, and restore idle state.
   * @returns whether an active Bridge interaction was reset.
   */
  async resetSession(): Promise<BridgeResetSessionResult> {
    this.assertNotDisposed()
    if (this.resetting !== undefined) return this.resetting
    if (!this.hasActiveSession()) return { reset: false }

    const resetting = this.performReset()
    this.resetting = resetting
    try {
      return await resetting
    } finally {
      this.resetting = undefined
    }
  }

  /** Cancel in-flight work and close any browser still owned by the plugin. */
  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    let firstError: unknown
    if (this.resetting !== undefined) {
      try {
        await this.resetting
      } catch (error) {
        firstError = error
      }
    }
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
    if (firstError !== undefined) {
      if (firstError instanceof Error) throw firstError
      /* v8 ignore next -- runtime-owned adapters throw Error instances; this contains foreign defects. */
      throw new BridgeError('BRIDGE_SESSION_BUSY', { cause: firstError })
    }
  }

  private hasActiveSession(): boolean {
    return this.state.phase !== 'idle'
      || this.browser !== undefined
      || this.activeOperation !== undefined
  }

  private async performReset(): Promise<BridgeResetSessionResult> {
    const operation = this.activeOperation
    if (operation !== undefined) {
      try {
        await operation.cancel()
      } catch (_cancellationFailed) {
        // ActiveOperation.cancel waits for settlement before reporting a cancellation-control failure.
      }
    }

    const browser = this.browser
    if (browser !== undefined) {
      try {
        await this.dependencies.chrome.closeSession(browser)
      } catch (error) {
        if (error instanceof BridgeError
          && (error.code === 'CHROME_CLOSE_FAILED' || error.code === 'PROFILE_CLEANUP_FAILED')) {
          throw error
        }
        throw new BridgeError('BRIDGE_RESET_FAILED', { cause: error })
      }
      this.browser = undefined
    }

    this.state = idleBridgeSession()
    return { reset: true }
  }

  private assertAvailable(): void {
    this.assertNotDisposed()
    if (this.resetting !== undefined) throw new BridgeError('BRIDGE_SESSION_BUSY')
  }

  private assertNotDisposed(): void {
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
