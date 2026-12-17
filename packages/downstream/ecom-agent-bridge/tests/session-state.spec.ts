import { describe, expect, it } from 'vitest'
import {
  beginCloseBrowser,
  beginLogin,
  beginReport,
  failLoginBeforeBrowser,
  finishCloseBrowser,
  finishReport,
  finishSuccessfulLogin,
  idleBridgeSession,
  type BridgeSessionState,
} from '../src/session-state.ts'

const ID_A = 'report:job-1:attempt:1'
const ID_B = 'report:job-2:attempt:1'

function browserOpenForLogin(): BridgeSessionState {
  return finishSuccessfulLogin(beginLogin(idleBridgeSession(), ID_A), ID_A)
}

describe('bridge session state', () => {
  it('lets the login session hold one browser until close', () => {
    const running = beginLogin(idleBridgeSession(), ID_A)
    expect(running).toEqual({ phase: 'login-running', bridgeSessionId: ID_A })

    const open = finishSuccessfulLogin(running, ID_A)
    expect(open).toEqual({ phase: 'browser-open', bridgeSessionId: ID_A })

    expect(beginCloseBrowser(open, ID_A)).toEqual({ phase: 'closing-browser', bridgeSessionId: ID_A })
  })

  it('rejects report generation while that browser is still open', () => {
    expect(() => beginReport(browserOpenForLogin(), ID_A)).toThrow(expect.objectContaining({
      code: 'BROWSER_STILL_OPEN',
    }))
  })

  it('rejects login from another bridgeSessionId while a browser is open', () => {
    expect(() => beginLogin(browserOpenForLogin(), ID_B)).toThrow(expect.objectContaining({
      code: 'BRIDGE_SESSION_BUSY',
    }))
  })

  it('allows one report with the same id after its browser is closed', () => {
    const closed = finishCloseBrowser(beginCloseBrowser(browserOpenForLogin(), ID_A), ID_A, 'completed')
    expect(closed).toEqual({ phase: 'browser-closed', bridgeSessionId: ID_A })

    const report = beginReport(closed, ID_A)
    expect(report).toEqual({
      phase: 'report-running',
      bridgeSessionId: ID_A,
      afterBrowser: true,
    })
    expect(finishReport(report, ID_A)).toEqual({ phase: 'idle' })
  })

  it.each(['failed', 'cancelled'] as const)(
    'releases the id after a %s browser close',
    (reason) => {
      const closed = finishCloseBrowser(beginCloseBrowser(browserOpenForLogin(), ID_A), ID_A, reason)
      expect(closed).toEqual({ phase: 'idle' })
    },
  )

  it('distinguishes a missing browser from another active interaction', () => {
    expect(() => beginCloseBrowser(idleBridgeSession(), ID_A)).toThrow(
      expect.objectContaining({ code: 'NO_ACTIVE_BROWSER' }),
    )

    const closed = finishCloseBrowser(beginCloseBrowser(browserOpenForLogin(), ID_A), ID_A, 'completed')
    expect(() => beginCloseBrowser(closed, ID_A)).toThrow(
      expect.objectContaining({ code: 'NO_ACTIVE_BROWSER' }),
    )
    expect(() => beginCloseBrowser(closed, ID_B)).toThrow(
      expect.objectContaining({ code: 'BRIDGE_SESSION_BUSY' }),
    )
    expect(() => beginCloseBrowser(beginReport(idleBridgeSession(), ID_A), ID_A)).toThrow(
      expect.objectContaining({ code: 'BRIDGE_SESSION_BUSY' }),
    )
  })

  it('allows a direct report with a fresh id and ends it on success or failure', () => {
    const report = beginReport(idleBridgeSession(), ID_B)
    expect(report).toEqual({
      phase: 'report-running',
      bridgeSessionId: ID_B,
      afterBrowser: false,
    })
    expect(finishReport(report, ID_B)).toEqual({ phase: 'idle' })
  })

  it('releases the id when login fails before Chrome is launched', () => {
    const state = failLoginBeforeBrowser(beginLogin(idleBridgeSession(), ID_A), ID_A)
    expect(state).toEqual({ phase: 'idle' })
  })

  it('keeps browser ownership when login fails or is cancelled after launch', () => {
    expect(finishSuccessfulLogin(beginLogin(idleBridgeSession(), ID_A), ID_A, false)).toEqual({
      phase: 'browser-open',
      bridgeSessionId: ID_A,
    })
  })

  it('rejects a second operation while login, report, or close is running', () => {
    const login = beginLogin(idleBridgeSession(), ID_A)
    expect(() => beginReport(login, ID_A)).toThrow(expect.objectContaining({ code: 'BRIDGE_SESSION_BUSY' }))

    const report = beginReport(idleBridgeSession(), ID_A)
    expect(() => beginLogin(report, ID_B)).toThrow(expect.objectContaining({ code: 'BRIDGE_SESSION_BUSY' }))

    const closing = beginCloseBrowser(browserOpenForLogin(), ID_A)
    expect(() => beginReport(closing, ID_A)).toThrow(expect.objectContaining({ code: 'BRIDGE_SESSION_BUSY' }))
  })

  it('rejects transitions whose phase or bridgeSessionId does not match', () => {
    const login = beginLogin(idleBridgeSession(), ID_A)
    const open = browserOpenForLogin()
    const report = beginReport(idleBridgeSession(), ID_A)
    const closed = finishCloseBrowser(beginCloseBrowser(open, ID_A), ID_A, 'completed')

    expect(() => beginLogin(login, ID_B)).toThrow(expect.objectContaining({ code: 'BRIDGE_SESSION_BUSY' }))
    expect(() => beginLogin(login, ID_A)).toThrow(expect.objectContaining({ code: 'BRIDGE_SESSION_BUSY' }))
    expect(() => failLoginBeforeBrowser(idleBridgeSession(), ID_A)).toThrow(expect.objectContaining({ code: 'BRIDGE_SESSION_BUSY' }))
    expect(() => failLoginBeforeBrowser(login, ID_B)).toThrow(expect.objectContaining({ code: 'BRIDGE_SESSION_BUSY' }))
    expect(() => finishSuccessfulLogin(login, ID_B)).toThrow(expect.objectContaining({ code: 'BRIDGE_SESSION_BUSY' }))
    expect(() => beginCloseBrowser(open, ID_B)).toThrow(expect.objectContaining({ code: 'BRIDGE_SESSION_BUSY' }))
    expect(() => beginCloseBrowser(closed, ID_A)).toThrow(expect.objectContaining({ code: 'NO_ACTIVE_BROWSER' }))
    expect(() => finishCloseBrowser(open, ID_A, 'completed')).toThrow(expect.objectContaining({ code: 'BRIDGE_SESSION_BUSY' }))
    expect(() => finishCloseBrowser(beginCloseBrowser(open, ID_A), ID_B, 'completed')).toThrow(expect.objectContaining({ code: 'BRIDGE_SESSION_BUSY' }))
    expect(() => beginReport(open, ID_B)).toThrow(expect.objectContaining({ code: 'BRIDGE_SESSION_BUSY' }))
    expect(() => finishReport(report, ID_B)).toThrow(expect.objectContaining({ code: 'BRIDGE_SESSION_BUSY' }))
  })
})
