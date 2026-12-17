/** Single-operation lifecycle for externally named bridge interactions. */

import { BridgeError } from './error.ts'

/** Lifecycle phase of the bridge's sole active interaction. */
export type BridgeSessionPhase = 'idle' | 'login-running' | 'browser-open' | 'closing-browser' | 'browser-closed' | 'report-running'

/** Why a caller relinquished the browser for one interaction. */
export type BridgeCloseReason = 'completed' | 'failed' | 'cancelled'

/** The currently running login, report, or close operation. */
export interface ActiveOperation {
  /** Public operation name that cancellation targets. */
  kind: 'login' | 'report'
  /** Caller-provided opaque interaction id. */
  bridgeSessionId: string
  /** Stop the operation and wait for its Agent to settle. */
  cancel(): Promise<void>
}

/** Discriminated bridge state that reserves one external id at a time. */
export type BridgeSessionState =
  | { phase: 'idle' }
  | { phase: 'login-running'; bridgeSessionId: string }
  | { phase: 'browser-open'; bridgeSessionId: string }
  | { phase: 'closing-browser'; bridgeSessionId: string }
  | { phase: 'browser-closed'; bridgeSessionId: string }
  | { phase: 'report-running'; bridgeSessionId: string; afterBrowser: boolean }

/**
 * Create the idle initial state.
 * @returns a fresh idle bridge state.
 */
export function idleBridgeSession(): BridgeSessionState {
  return { phase: 'idle' }
}

function busy(): never {
  throw new BridgeError('BRIDGE_SESSION_BUSY')
}

function requireId(state: BridgeSessionState, id: string): void {
  if (state.phase !== 'idle' && state.bridgeSessionId !== id) busy()
}

/**
 * Reject login unless no bridge interaction is active.
 * @param state - current bridge state.
 * @param id - requested opaque interaction id.
 */
export function assertCanLogin(state: BridgeSessionState, id: string): void {
  requireId(state, id)
  if (state.phase !== 'idle') busy()
}

/**
 * Reserve the sole bridge slot for one login request.
 * @param state - current bridge state.
 * @param id - caller-provided interaction id.
 * @returns login-running state.
 */
export function beginLogin(state: BridgeSessionState, id: string): BridgeSessionState {
  assertCanLogin(state, id)
  return { phase: 'login-running', bridgeSessionId: id }
}

/**
 * Release a login slot when failure happened before Bridge owned a Chrome process.
 * @param state - current bridge state.
 * @param id - login interaction id.
 * @returns idle state.
 */
export function failLoginBeforeBrowser(state: BridgeSessionState, id: string): BridgeSessionState {
  if (state.phase !== 'login-running' || state.bridgeSessionId !== id) busy()
  return idleBridgeSession()
}

/**
 * Record that Bridge launched and continues to own the login browser.
 * @param state - current bridge state.
 * @param id - login interaction id.
 * @param _succeeded - whether login succeeded; failure and cancellation retain the browser too.
 * @returns browser-open state.
 */
export function finishSuccessfulLogin(
  state: BridgeSessionState,
  id: string,
  _succeeded = true,
): BridgeSessionState {
  if (state.phase !== 'login-running' || state.bridgeSessionId !== id) busy()
  return { phase: 'browser-open', bridgeSessionId: id }
}

/**
 * Reject close unless this interaction owns the open browser.
 * @param state - current bridge state.
 * @param id - requested opaque interaction id.
 */
export function assertCanClose(state: BridgeSessionState, id: string): void {
  if (state.phase === 'idle'
    || (state.phase === 'browser-closed' && state.bridgeSessionId === id)) {
    throw new BridgeError('NO_ACTIVE_BROWSER')
  }
  requireId(state, id)
  if (state.phase !== 'browser-open') busy()
}

/**
 * Reserve the bridge-owned browser for close.
 * @param state - current bridge state.
 * @param id - browser owner interaction id.
 * @returns closing-browser state.
 */
export function beginCloseBrowser(state: BridgeSessionState, id: string): BridgeSessionState {
  assertCanClose(state, id)
  return { phase: 'closing-browser', bridgeSessionId: id }
}

/**
 * Finish browser and profile cleanup. A completed close retains the id for one report;
 * failure and cancellation release the interaction for same-id recovery.
 * @param state - current bridge state.
 * @param id - closing interaction id.
 * @param reason - whether the browser work completed or ended in failure/cancellation.
 * @returns browser-closed state after completion, otherwise idle state.
 */
export function finishCloseBrowser(
  state: BridgeSessionState,
  id: string,
  reason: BridgeCloseReason,
): BridgeSessionState {
  if (state.phase !== 'closing-browser' || state.bridgeSessionId !== id) busy()
  if (reason !== 'completed') return idleBridgeSession()
  return { phase: 'browser-closed', bridgeSessionId: id }
}

/**
 * Reject report generation when the same browser remains open or another interaction owns the slot.
 * @param state - current bridge state.
 * @param id - requested opaque interaction id.
 */
export function assertCanReport(state: BridgeSessionState, id: string): void {
  if (state.phase === 'idle') return
  if (state.phase === 'browser-closed' && state.bridgeSessionId === id) return
  if (state.phase === 'browser-open' && state.bridgeSessionId === id) {
    throw new BridgeError('BROWSER_STILL_OPEN')
  }
  busy()
}

/**
 * Reserve the sole slot for one report operation.
 * @param state - current bridge state.
 * @param id - caller-provided interaction id.
 * @returns report-running state.
 */
export function beginReport(state: BridgeSessionState, id: string): BridgeSessionState {
  assertCanReport(state, id)
  return {
    phase: 'report-running',
    bridgeSessionId: id,
    afterBrowser: state.phase === 'browser-closed',
  }
}

/**
 * End the interaction after report success, failure, or cancellation.
 * @param state - current bridge state.
 * @param id - report interaction id.
 * @returns idle state.
 */
export function finishReport(state: BridgeSessionState, id: string): BridgeSessionState {
  if (state.phase !== 'report-running' || state.bridgeSessionId !== id) busy()
  return idleBridgeSession()
}
