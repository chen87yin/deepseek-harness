import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CdpLoginBrowser,
  WebSocketCdpConnection,
} from '../src/login-tools.ts'

type Listener = (event?: { data?: unknown }) => void

class FakeWebSocket {
  static latest: FakeWebSocket
  static responder: (socket: FakeWebSocket, request: { id: number; method: string }) => void
  readonly listeners = new Map<string, Listener[]>()
  readonly sent: string[] = []
  closed = false

  constructor(readonly url: string) {
    FakeWebSocket.latest = this
    queueMicrotask(() => {
      this.emit('open')
    })
  }

  addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }

  emit(type: string, event?: { data?: unknown }): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }

  send(data: string): void {
    this.sent.push(data)
    const request = JSON.parse(data) as { id: number; method: string }
    FakeWebSocket.responder(this, request)
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.emit('close')
  }
}

const PROFILE = {
  platform: 'TAOBAO',
  loginUrl: 'https://example.test/login',
  loginAccount: 'account',
  loginPassword: 'secret-password',
} as const

function response(socket: FakeWebSocket, request: { id: number }, result: unknown): void {
  socket.emit('message', {
    data: JSON.stringify({ id: request.id, result }),
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('default CDP login connection', () => {
  it('connects over WebSocket, ignores malformed frames, fills, detaches, and closes cleanly', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket)
    FakeWebSocket.responder = (socket, request) => {
      if (request.method === 'Target.getTargets') {
        socket.emit('message', { data: { not: 'a string' } })
        socket.emit('message', { data: '{invalid-json' })
        socket.emit('message', { data: '{}' })
        socket.emit('message', { data: JSON.stringify({ id: 999, result: {} }) })
        response(socket, request, {
          targetInfos: [{ targetId: 'page-1', type: 'page', url: 'https://example.test/login' }],
        })
      } else if (request.method === 'Target.attachToTarget') {
        response(socket, request, { sessionId: 'session-1' })
      } else if (request.method === 'Runtime.evaluate') {
        response(socket, request, { result: { value: { status: 'ok', submitted: true } } })
      } else {
        response(socket, request, {})
      }
    }

    await expect(new CdpLoginBrowser().fill(
      'ws://127.0.0.1:9222/devtools/browser/test',
      PROFILE,
      { accountSelector: '#account', passwordSelector: '#password', submitSelector: '#submit' },
      new AbortController().signal,
    )).resolves.toEqual({ filled: true, submitted: true })
    expect(FakeWebSocket.latest.closed).toBe(true)
    FakeWebSocket.latest.emit('error')
  })

  it('maps CDP error responses to a fixed tool message without echoing the payload', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket)
    FakeWebSocket.responder = (socket, request) => {
      socket.emit('message', {
        data: JSON.stringify({
          id: request.id,
          error: { message: 'secret-password must not escape' },
        }),
      })
    }

    await expect(new CdpLoginBrowser().fill(
      'ws://browser',
      PROFILE,
      { accountSelector: '#account', passwordSelector: '#password' },
      new AbortController().signal,
    )).rejects.toMatchObject({
      code: 'BRIDGE_LOGIN_CDP_FAILED',
      message: 'Chrome rejected a CDP command',
    })
  })

  it('maps a result-less CDP response to a failed command', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket)
    FakeWebSocket.responder = (socket, request) => {
      socket.emit('message', { data: JSON.stringify({ id: request.id }) })
    }

    await expect(new CdpLoginBrowser().fill(
      'ws://browser',
      PROFILE,
      { accountSelector: '#account', passwordSelector: '#password' },
      new AbortController().signal,
    )).rejects.toMatchObject({ code: 'BRIDGE_LOGIN_CDP_FAILED' })
  })

  it('rejects commands after close and makes close idempotent', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket)
    const controller = new AbortController()
    const connecting = WebSocketCdpConnection.connect('ws://browser', controller.signal)
    const connection = await connecting
    await connection.close()
    await connection.close()

    await expect(connection.call('Target.getTargets')).rejects.toMatchObject({
      code: 'BRIDGE_LOGIN_CDP_FAILED',
    })
  })

  it('contains unexpected close, socket error, and caller cancellation', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket)
    FakeWebSocket.responder = (socket) => {
      socket.emit('close')
    }
    await expect(new CdpLoginBrowser().fill(
      'ws://browser/close',
      PROFILE,
      { accountSelector: '#account', passwordSelector: '#password' },
      new AbortController().signal,
    )).rejects.toMatchObject({ code: 'BRIDGE_LOGIN_CDP_FAILED' })

    FakeWebSocket.responder = () => {}
    const connecting = new CdpLoginBrowser().fill(
      'ws://browser/error',
      PROFILE,
      { accountSelector: '#account', passwordSelector: '#password' },
      new AbortController().signal,
    )
    FakeWebSocket.latest.emit('error')
    await expect(connecting).rejects.toMatchObject({ code: 'BRIDGE_LOGIN_CDP_FAILED' })

    const controller = new AbortController()
    const pending = new CdpLoginBrowser().fill(
      'ws://browser/abort',
      PROFILE,
      { accountSelector: '#account', passwordSelector: '#password' },
      controller.signal,
    )
    await vi.waitFor(() => {
      expect(FakeWebSocket.latest.sent).toHaveLength(1)
    })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ code: 'BRIDGE_LOGIN_CDP_FAILED' })
  })
})
