/** Local Windows agent bridge plugin. */

import type { Context } from '@deepseek-ai/cordis'
import { Config, validateBridgeConfig, type BridgeConfig } from './config.ts'
import { activateBridge, createDefaultBridgeDependencies } from './plugin.ts'

/** Cordis plugin identity. */
export const name = 'ecom-agent-bridge'

/** Services required to create one-shot login and report Agents. */
export const inject = ['agentDefaultModel', 'agents', 'skills']

export { Config, type BridgeConfig }

/**
 * Validate configuration, clean stale Bridge-owned state, and begin serving the local pipe.
 * @param ctx - Cordis context supplying Agent, Skill, and lifecycle services.
 * @param input - profile-owned bridge configuration.
 */
export async function apply(ctx: Context, input: BridgeConfig): Promise<void> {
  await activateBridge(
    ctx,
    validateBridgeConfig(Config(input)),
    createDefaultBridgeDependencies(),
  )
}
