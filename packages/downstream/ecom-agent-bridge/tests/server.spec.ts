import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createConnection } from 'node:net'
import { Duplex } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BridgeError } from '../src/error.ts'
import {
  BridgeLineConnection,
  BRIDGE_MAX_MESSAGE_BYTES,
  NamedPipeServer,
  type BridgeRequestHandler,
} from '../src/server.ts'

const REQUEST_ID = '2f8fbc6e-3df4-4a0a-9dc1-45c7995df0be'
const REQUEST = JSON.stringify({
  type: 'request',
  requestId: REQUEST_ID,
  method: 'bridge.closeBrowser',
  params: { bridgeSessionId: 'session-1', reason: 'completed' },
})
const HELLO = JSON.stringify({
  type: 'bridge.hello',
  protocolVersion: 1,
  role: 'caller',
  authToken: 'token',
})

class MemoryDuplex extends Duplex {
  partner!: MemoryDuplex

  override _read(): void {}

  override _write(chunk: Buffer, _encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
    this.partner.push(Buffer.from(chunk))
    callback()
  }

  override _destroy(error: Error | null, callback: (error?: Error | null) => void): void {
    if (this.partner !== undefined && !this.partner.destroyed) this.partner.destroy(error ?? undefined)
    callback(error)
  }
}

function pair(): { server: MemoryDuplex; client: MemoryDuplex } {
  const server = new MemoryDuplex()
  const client = new MemoryDuplex()
  server.partner = client
  client.partner = server
  return { server, client }
}

function lines(socket: Duplex): {
  next(): Promise<string>
} {
  const queue: string[] = []
  let buffered = ''
  const waiters: Array<(line: string) => void> = []
  socket.on('data', (chunk: Buffer) => {
    buffered += chunk.toString('utf8')
    for (let newline = buffered.indexOf('\n'); newline >= 0; newline = buffered.indexOf('\n')) {
      const line = buffered.slice(0, newline)
      buffered = buffered.slice(newline + 1)
      const waiter = waiters.shift()
      if (waiter === undefined) queue.push(line)
      else waiter(line)
    }
  })
  return {
    next: () => queue.length > 0
      ? Promise.resolve(queue.shift()!)
      : new Promise(resolve => waiters.push(resolve)),
  }
}

function closed(socket: Duplex): Promise<void> {
  return new Promise(resolve => socket.once('close', () => resolve()))
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('BridgeLineConnection', () => {
  it('authenticates and dispatches a following coalesced request line', async () => {
    const connection = pair()
    const handler: BridgeRequestHandler = { invoke: vi.fn(async () => ({ accepted: true })) }
    new BridgeLineConnection(connection.server, 'token', handler)
    const output = lines(connection.client)

    connection.client.write(`${HELLO}\n${REQUEST}\n`)

    await expect(output.next()).resolves.toBe(JSON.stringify({
      type: 'response',
      requestId: REQUEST_ID,
      ok: true,
      result: { accepted: true },
    }))
    expect(handler.invoke).toHaveBeenCalledOnce()
  })

  it('closes without dispatch for bad authentication and malformed requests', async () => {
    const badAuth = pair()
    const handler = { invoke: vi.fn() }
    new BridgeLineConnection(badAuth.server, 'expected', handler)
    const badAuthClosed = closed(badAuth.client)
    badAuth.client.write(`${JSON.stringify({
      type: 'bridge.hello',
      protocolVersion: 1,
      role: 'caller',
      authToken: 'wrong',
    })}\n`)
    await badAuthClosed

    const malformed = pair()
    new BridgeLineConnection(malformed.server, 'token', handler)
    const malformedClosed = closed(malformed.client)
    malformed.client.write(`${HELLO}\n{not-json}\n`)
    await malformedClosed
    expect(handler.invoke).not.toHaveBeenCalled()
  })

  it('closes an oversized message before dispatch', async () => {
    const connection = pair()
    const handler = { invoke: vi.fn() }
    new BridgeLineConnection(connection.server, 'token', handler)
    const outputClosed = closed(connection.client)
    connection.client.write(`${HELLO}\n`)
    connection.client.write('x'.repeat(BRIDGE_MAX_MESSAGE_BYTES + 1))
    await outputClosed
    expect(handler.invoke).not.toHaveBeenCalled()
  })

  it('returns a safe BridgeError response without its internal cause', async () => {
    const connection = pair()
    const handler: BridgeRequestHandler = {
      invoke: async () => {
        throw new BridgeError('BRIDGE_SESSION_BUSY', {
          cause: new Error('password=secret-candidate'),
        })
      },
    }
    new BridgeLineConnection(connection.server, 'token', handler)
    const output = lines(connection.client)

    connection.client.write(`${HELLO}\n${REQUEST}\n`)

    const response = await output.next()
    expect(JSON.parse(response)).toEqual({
      type: 'response',
      requestId: REQUEST_ID,
      ok: false,
      error: {
        code: 'BRIDGE_SESSION_BUSY',
        message: 'Another bridge session is active',
      },
    })
    expect(response).not.toContain('secret-candidate')
  })
})

describe('NamedPipeServer', () => {
  it.runIf(process.platform === 'win32')('publishes discovery, serves a request, and removes its file on close', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-bridge-pipe-'))
    const discoveryFile = join(root, 'dsh-bridge.json')
    const server = new NamedPipeServer({
      handler: {
        invoke: async request => ({ method: request.method }),
      },
      discoveryFile,
      authToken: 'test-token',
    })
    try {
      const discovery = await server.start()
      expect(JSON.parse(await readFile(discoveryFile, 'utf8'))).toEqual(discovery)
      expect(discovery.pipeName).toMatch(/^\\\\\.\\pipe\\dsh-ecom-agent-bridge-/u)

      const socket = createConnection(discovery.pipeName)
      await new Promise<void>((resolve, reject) => {
        socket.once('connect', resolve)
        socket.once('error', reject)
      })
      const output = lines(socket)
      socket.write(`${JSON.stringify({
        type: 'bridge.hello',
        protocolVersion: 1,
        role: 'caller',
        authToken: discovery.authToken,
      })}\n${REQUEST}\n`)

      expect(JSON.parse(await output.next())).toEqual({
        type: 'response',
        requestId: REQUEST_ID,
        ok: true,
        result: { method: 'bridge.closeBrowser' },
      })
      socket.destroy()
      await server.close()
      await expect(readFile(discoveryFile, 'utf8')).rejects.toThrow()
    } finally {
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  })
})
