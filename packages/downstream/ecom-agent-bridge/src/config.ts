/** Validated deployment configuration for local bridge paths and operation bounds. */

import Schema from '@deepseek-ai/schemastery'

/** Bridge configuration supplied by the owning DSH profile. */
export interface BridgeConfig {
  /** Absolute path to the Chrome executable launched for login. */
  chromeExecutablePath: string
  /** Positive deadline for Chrome process launch acknowledgement. */
  chromeStartupTimeoutMs: number
  /** Positive deadline for terminating all Chrome processes. */
  chromeExitTimeoutMs: number
  /** Absolute directory containing caller-owned Chrome templates. */
  templateRoot: string
  /** Absolute marker file describing the active template. */
  templateMarkerPath: string
  /** Absolute root owned exclusively by this bridge for session profiles. */
  profileRoot: string
  /** Absolute root containing caller-owned report workspaces. */
  workspaceRoot: string
  /** Stable Chrome extension id installed in every accepted template. */
  extensionId: string
  /** Existing DSH skill that logs in to the requested platforms. */
  loginSkillName: string
  /** Existing DSH skill that writes report artifacts. */
  reportSkillName: string
}

const windowsAbsolutePath = /^(?:[A-Za-z]:[\\/]|\\\\)/u
const extensionId = /^[a-p]{32}$/u
const nonBlank = /\S/u
const positiveTimeout = (value: number): boolean => Number.isSafeInteger(value) && value > 0

/** Validate every bridge deployment choice before activation. */
export const Config: Schema<BridgeConfig> = Schema.object({
  chromeExecutablePath: Schema.string().pattern(windowsAbsolutePath).required(),
  chromeStartupTimeoutMs: Schema.number().min(1).max(2 ** 31 - 1).step(1).required(),
  chromeExitTimeoutMs: Schema.number().min(1).max(2 ** 31 - 1).step(1).required(),
  templateRoot: Schema.string().pattern(windowsAbsolutePath).required(),
  templateMarkerPath: Schema.string().pattern(windowsAbsolutePath).required(),
  profileRoot: Schema.string().pattern(windowsAbsolutePath).required(),
  workspaceRoot: Schema.string().pattern(windowsAbsolutePath).required(),
  extensionId: Schema.string().pattern(extensionId).required(),
  loginSkillName: Schema.string().pattern(nonBlank).required(),
  reportSkillName: Schema.string().pattern(nonBlank).required(),
})

/**
 * Reject invalid runtime bounds that Schemastery's schema does not express as a predicate.
 * @param config - resolved bridge configuration.
 * @returns the same validated configuration.
 */
export function validateBridgeConfig(config: BridgeConfig): BridgeConfig {
  if (!positiveTimeout(config.chromeStartupTimeoutMs)
    || !positiveTimeout(config.chromeExitTimeoutMs)) {
    throw /* plain-error: Schemastery has no positive-safe-integer predicate for these bounds. */ new Error('bridge timeouts must be positive safe integers')
  }
  return config
}
