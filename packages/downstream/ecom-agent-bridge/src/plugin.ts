/** Composable activation lifecycle for the bridge service and its Named Pipe. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-skill'
import { createBridgeAgentRunner, BridgeRuntime } from './bridge.ts'
import { runSkill, type BridgeAgentRunner } from './agent-runtime.ts'
import { ChromeManager, WindowsChromeBackend } from './chrome.ts'
import type { BridgeConfig } from './config.ts'
import { NamedPipeServer } from './server.ts'
import { TemplateCatalog } from './template.ts'

/** Replaceable adapters used by composition tests and alternate local hosts. */
export interface BridgeActivationAdapters {
  /** Owner of Chrome process and copied-profile operations. */
  chrome?: Pick<ChromeManager, 'endAllChrome' | 'cleanupResiduals' | 'createSession' | 'closeSession'>
  /** One-shot DSH Agent runner. */
  agentRunner?: BridgeAgentRunner
  /** Named Pipe server lifecycle. */
  server?: Pick<NamedPipeServer, 'start' | 'stopAccepting' | 'close'>
}

/**
 * Activate the bridge only after startup residue cleanup removes old Bridge-owned browser state.
 * @param ctx - Cordis context supplying Agent and Skill services plus effect ownership.
 * @param config - validated deployment configuration.
 * @param adapters - optional composition adapters for focused lifecycle tests.
 */
export async function activateBridge(
  ctx: Context,
  config: BridgeConfig,
  adapters: BridgeActivationAdapters = {},
): Promise<void> {
  const chrome = adapters.chrome ?? new ChromeManager({
    config,
    backend: new WindowsChromeBackend(),
  })
  const runtimeRef: { current?: BridgeRuntime } = {}
  const templates = new TemplateCatalog({
    templateRoot: config.templateRoot,
    templateMarkerPath: config.templateMarkerPath,
    extensionId: config.extensionId,
    isSessionProfile: candidate => runtimeRef.current?.isSessionProfile(candidate) ?? false,
  })
  const agentRunner = adapters.agentRunner ?? createBridgeAgentRunner(request =>
    runSkill({ agents: ctx.agents, skills: ctx.skills }, request))
  const runtime = new BridgeRuntime({
    config,
    templates,
    chrome,
    agentRunner,
  })
  runtimeRef.current = runtime
  const server = adapters.server ?? new NamedPipeServer({ handler: runtime })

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
    if (failure !== undefined) throw failure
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
    throw error
  }
}
