/** Minimal Chrome DevTools endpoint discovery and browser-close requests. */

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { HarnessError } from '@deepseek-ai/dsh-error'

/** Internal failure raised while discovering or controlling Chrome over CDP. */
export class BridgeCdpError extends HarnessError {
  /** @param message - non-secret CDP diagnostic. @param options - preserved transport cause. */
  constructor(message: string, options?: ErrorOptions) {
    super(message, 'BRIDGE_CDP_ERROR', options)
  }
}

/**
 * Wait until Chrome publishes a browser WebSocket endpoint in its private profile.
 * @param profileDirectory - Chrome user-data-dir owned by the bridge.
 * @param timeoutMs - maximum wait after the process starts.
 * @param hasExited - whether the owned process has already left.
 * @returns the browser WebSocket endpoint.
 */
export async function waitForChromeCdp(
  profileDirectory: string,
  timeoutMs: number,
  hasExited: () => boolean,
): Promise<string> {
  const deadline = Date.now() + timeoutMs
  const activePort = join(profileDirectory, 'DevToolsActivePort')
  while (Date.now() < deadline) {
    if (hasExited()) throw new BridgeCdpError('Chrome exited before its CDP endpoint became ready')
    try {
      const [port, browserPath] = (await readFile(activePort, 'utf8')).trim().split(/\r?\n/u)
      if (port !== undefined && browserPath !== undefined && /^\d+$/u.test(port) && browserPath.startsWith('/devtools/browser/')) {
        return `ws://127.0.0.1:${port}${browserPath}`
      }
    } catch (_notReady) {
      // The active-port file is absent or partially written until Chrome finishes startup.
    }
    await delay(100)
  }
  throw new BridgeCdpError('Chrome CDP endpoint did not become ready before the deadline')
}

/**
 * Ask the exact Chrome instance at a browser endpoint to close normally.
 * @param endpoint - browser WebSocket endpoint returned from its private profile.
 * @param timeoutMs - maximum wait for the socket to close.
 */
export async function requestBrowserClose(endpoint: string, timeoutMs: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const socket = new WebSocket(endpoint)
    let sent = false
    let settled = false
    const finish = (error?: BridgeCdpError): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error === undefined) resolve()
      else reject(error)
    }
    const timer = setTimeout(() => {
      socket.close()
      finish(new BridgeCdpError('Chrome did not close over CDP before the deadline'))
    }, timeoutMs)
    socket.addEventListener('open', () => {
      sent = true
      socket.send(JSON.stringify({ id: 1, method: 'Browser.close' }))
    })
    socket.addEventListener('close', () => {
      if (sent) finish()
      else finish(new BridgeCdpError('Chrome CDP connection closed before Browser.close was sent'))
    })
    socket.addEventListener('error', () => {
      finish(new BridgeCdpError('Chrome CDP connection failed'))
    })
  })
}
