/** Composable activation lifecycle for the bridge service and its Named Pipe. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-default-model'
import type {} from '@deepseek-ai/dsh-permission-presets'
import type {} from '@deepseek-ai/dsh-skill'
import { createBridgeAgentRunner, BridgeRuntime } from './bridge.ts'
import { runSkill, type BridgeAgentRunner } from './agent-runtime.ts'
import { collectArtifacts, validateWorkspaceInputs } from './artifacts.ts'
import { ChromeManager, WindowsChromeBackend } from './chrome.ts'
import type { BridgeConfig } from './config.ts'
import { mountLoginTools } from './login-tools.ts'
import { mountReportTools, prepareReportWorkspace } from './report-tools.ts'
import { BridgeServerError, NamedPipeServer, type BridgeRequestHandler } from './server.ts'
import { TemplateCatalog } from './template.ts'

/** Replaceable factories used to compose the bridge lifecycle. */
export interface BridgeActivationDependencies {
  /** Owner of Chrome process and copied-profile operations. */
  chrome(config: BridgeConfig): Pick<ChromeManager, 'endAllChrome' | 'cleanupResiduals' | 'createSession' | 'closeSession'>
  /** One-shot DSH Agent runner. */
  agentRunner(ctx: Context): BridgeAgentRunner
  /** Named Pipe server lifecycle. */
  server(handler: BridgeRequestHandler): Pick<NamedPipeServer, 'start' | 'stopAccepting' | 'close'>
}

/**
 * Build the production dependencies for one bridge activation.
 * @returns factories for Chrome ownership, Skill Agents, and the local Named Pipe.
 */
export function createDefaultBridgeDependencies(): BridgeActivationDependencies {
  return {
    chrome: config => new ChromeManager({
      config,
      backend: new WindowsChromeBackend(),
    }),
    agentRunner: (ctx) => {
      return createBridgeAgentRunner((request) => {
        const permissionPresets = ctx.get('permissionPresets')
        return runSkill({
          agents: ctx.agents,
          skills: ctx.skills,
          agentDefaultModel: ctx.agentDefaultModel,
          ...permissionPresets === undefined ? {} : { permissionPresets },
        }, request)
      })
    },
    server: handler => new NamedPipeServer({ handler }),
  }
}

/**
 * Activate the bridge only after startup residue cleanup removes old Bridge-owned browser state.
 * @param ctx - Cordis context supplying Agent and Skill services plus effect ownership.
 * @param config - validated deployment configuration.
 * @param dependencies - optional composition factories for focused lifecycle tests.
 */
export async function activateBridge(
  ctx: Context,
  config: BridgeConfig,
  dependencies: BridgeActivationDependencies,
): Promise<void> {
  const chrome = dependencies.chrome(config)
  const runtimeRef: { current?: BridgeRuntime } = {}
  const templates = new TemplateCatalog({
    templateRoot: config.templateRoot,
    templateMarkerPath: config.templateMarkerPath,
    extensionId: config.extensionId,
    isSessionProfile: (candidate) => {
      /* v8 ignore next -- activation assigns the runtime synchronously before requests can enter. */
      if (runtimeRef.current === undefined) throw new BridgeServerError('bridge runtime is not active')
      return runtimeRef.current.isSessionProfile(candidate)
    },
  })
  const agentRunner = dependencies.agentRunner(ctx)
  const runtime = new BridgeRuntime({
    config,
    templates,
    chrome,
    agentRunner,
    mountLoginTools,
    mountReportTools,
    validateWorkspaceInputs,
    prepareReportWorkspace,
    collectArtifacts,
  })
  runtimeRef.current = runtime
  const server = dependencies.server(runtime)

  const dispose = async (): Promise<void> => {
    server.stopAccepting()
    let failure: unknown
    try {
      await runtime.dispose()
    } catch (error) {
      failure = error
    }
    try {
      await server.close()
    } catch (error) {
      failure ??= error
    }
    if (failure instanceof Error) throw failure
    if (failure !== undefined) throw new BridgeServerError('bridge cleanup failed', { cause: failure })
  }
  ctx.effect(() => dispose)

  try {
    await chrome.cleanupResiduals()
    await server.start()
  } catch (error) {
    try {
      await dispose()
    } catch (_cleanupFailed) {
      // Activation reports its primary failure; the rollback attempt still stopped owned resources.
    }
    if (error instanceof Error) throw error
    throw new BridgeServerError('bridge activation failed', { cause: error })
  }
}
