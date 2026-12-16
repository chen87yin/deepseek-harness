/** Local Windows agent bridge plugin. */

import type { Context } from '@deepseek-ai/cordis'
import { Config, validateBridgeConfig, type BridgeConfig } from './config.ts'

/** Cordis plugin identity. */
export const name = 'ecom-agent-bridge'

/** Services required before the later transport and runtime wiring activates. */
export const inject = [] as const

export { Config, validateBridgeConfig, type BridgeConfig }

/**
 * Validate the deployment configuration during plugin activation.
 * @param _ctx - Cordis context reserved for the bridge service lifecycle.
 * @param input - profile-owned bridge configuration.
 */
export function apply(_ctx: Context, input: BridgeConfig): void {
  validateBridgeConfig(Config(input))
}
