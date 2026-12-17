/** Stable public failures of the local bridge protocol. */

import { HarnessError } from '@deepseek-ai/dsh-error'

/** Public error codes returned by bridge calls. */
export const BRIDGE_ERROR_CODES = [
  'TEMPLATE_NOT_READY',
  'TEMPLATE_INVALID',
  'BRIDGE_SESSION_BUSY',
  'NO_ACTIVE_BROWSER',
  'BROWSER_STILL_OPEN',
  'CHROME_CLOSE_FAILED',
  'CHROME_LAUNCH_FAILED',
  'LOGIN_FAILED',
  'LOGIN_CANCELLED',
  'PROFILE_CLEANUP_FAILED',
  'REPORT_GENERATION_FAILED',
  'REPORT_CANCELLED',
  'INVALID_WORKSPACE',
  'BRIDGE_RESET_FAILED',
] as const

/** Machine-routable bridge failure class. */
export type BridgeErrorCode = typeof BRIDGE_ERROR_CODES[number]

const MESSAGES: Readonly<Record<BridgeErrorCode, string>> = {
  TEMPLATE_NOT_READY: 'Chrome template has not been synchronized',
  TEMPLATE_INVALID: 'Chrome template is invalid',
  BRIDGE_SESSION_BUSY: 'Another bridge session is active',
  NO_ACTIVE_BROWSER: 'The bridge session has no active browser',
  BROWSER_STILL_OPEN: 'The bridge browser is still open',
  CHROME_CLOSE_FAILED: 'Chrome processes could not be closed',
  CHROME_LAUNCH_FAILED: 'The session Chrome could not be launched',
  LOGIN_FAILED: 'Platform login did not succeed',
  LOGIN_CANCELLED: 'Platform login was cancelled',
  PROFILE_CLEANUP_FAILED: 'The session profile could not be removed',
  REPORT_GENERATION_FAILED: 'Report generation did not produce valid artifacts',
  REPORT_CANCELLED: 'Report generation was cancelled',
  INVALID_WORKSPACE: 'The report workspace is invalid',
  BRIDGE_RESET_FAILED: 'The bridge session could not be reset',
}

/** Safe bridge failure whose public message never includes its cause. */
export class BridgeError extends HarnessError {
  /**
   * @param code - stable public failure code.
   * @param options - preserved internal cause, excluded from public serialization.
   */
  constructor(code: BridgeErrorCode, options?: ErrorOptions) {
    super(MESSAGES[code], code, options)
  }
}
