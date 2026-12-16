import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  BridgeCdpError,
  requestBrowserClose,
  waitForChromeCdp,
} from '../src/cdp.ts'

const roots: string[] = []

async function profile(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-bridge-cdp-'))
  roots.push(root)
  return root
}

class FakeWebSocket {
  static latest: FakeWebSocket
  readonly listeners = new Map<string, Array<(event?: unknown) => void>>()
  readonly sent: string[] = []
  closed = false

  constructor(readonly url: string) {
    FakeWebSocket.latest = this
  }

  addEventListener(type: string, listener: (event?: unknown) => void): void {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }

  emit(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener()
  }

  send(value: string): void {
    this.sent.push(value)
  }

  close(): void {
    this.closed = true
  }
}

afterEach(async () => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('waitForChromeCdp', () => {
  it('returns the browser endpoint published by an owned Chrome profile', async () => {
    const directory = await profile()
    await writeFile(join(directory, 'DevToolsActivePort'), '9222\n/devtools/browser/test\n')

    await expect(waitForChromeCdp(directory, 1_000, () => false))
      .resolves.toBe('ws://127.0.0.1:9222/devtools/browser/test')
  })

  it('fails immediately after process exit and fails at the deadline for an invalid port file', async () => {
    const directory = await profile()
    await expect(waitForChromeCdp(directory, 1_000, () => true)).rejects.toBeInstanceOf(BridgeCdpError)

    vi.useFakeTimers()
    await writeFile(join(directory, 'DevToolsActivePort'), 'not-a-port\n/devtools/browser/test\n')
    const pending = expect(waitForChromeCdp(directory, 50, () => false)).rejects.toBeInstanceOf(BridgeCdpError)
    await vi.advanceTimersByTimeAsync(200)
    await pending
  })

  it('retries a missing port file until the deadline', async () => {
    const directory = await profile()
    vi.useFakeTimers()
    const pending = expect(waitForChromeCdp(directory, 1, () => false)).rejects.toBeInstanceOf(BridgeCdpError)
    await vi.advanceTimersByTimeAsync(200)
    await pending
  })
})

describe('requestBrowserClose', () => {
  it('sends Browser.close and resolves when the browser socket closes', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket)
    const pending = requestBrowserClose('ws://browser/test', 1_000)
    const socket = FakeWebSocket.latest
    socket.emit('open')
    expect(socket.sent).toEqual([JSON.stringify({ id: 1, method: 'Browser.close' })])
    socket.emit('close')

    await expect(pending).resolves.toBeUndefined()
  })

  it('rejects socket errors and close before the command is sent', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket)
    const errored = requestBrowserClose('ws://browser/error', 1_000)
    FakeWebSocket.latest.emit('error')
    await expect(errored).rejects.toMatchObject({ code: 'BRIDGE_CDP_ERROR' })

    const earlyClose = requestBrowserClose('ws://browser/early', 1_000)
    FakeWebSocket.latest.emit('close')
    await expect(earlyClose).rejects.toMatchObject({ code: 'BRIDGE_CDP_ERROR' })
  })

  it('times out and closes the socket when Chrome never responds', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket)
    vi.useFakeTimers()
    const pending = expect(requestBrowserClose('ws://browser/timeout', 10))
      .rejects.toMatchObject({ code: 'BRIDGE_CDP_ERROR' })
    await vi.advanceTimersByTimeAsync(20)

    await pending
    expect(FakeWebSocket.latest.closed).toBe(true)
    FakeWebSocket.latest.emit('close')
  })
})
