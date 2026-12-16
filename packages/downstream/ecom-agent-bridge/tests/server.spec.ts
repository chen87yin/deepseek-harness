import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createConnection } from 'node:net'
import { Duplex } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { BridgeError } from '../src/error.ts'
import type { BridgeRequest } from '../src/protocol.ts'
import {
  BridgeLineConnection,
  BRIDGE_MAX_MESSAGE_BYTES,
  NamedPipeServer,
  type BridgeRequestHandler,
  type NamedPipeTransport,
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
const JsonObjectSchema = z.record(z.string(), z.json())

function jsonObject(text: string): Record<string, unknown> {
  return JsonObjectSchema.parse(JSON.parse(text))
}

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
  return new Promise(resolve => socket.once('close', () => {
    resolve()
  }))
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('BridgeLineConnection', () => {
  it('authenticates and dispatches a following coalesced request line', async () => {
    const connection = pair()
    const invoke = vi.fn<BridgeRequestHandler['invoke']>(async () => ({ accepted: true }))
    const handler: BridgeRequestHandler = { invoke }
    new BridgeLineConnection(connection.server, 'token', handler)
    const output = lines(connection.client)

    connection.client.write(`${HELLO}\n${REQUEST}\n`)

    await expect(output.next()).resolves.toBe(JSON.stringify({
      type: 'response',
      requestId: REQUEST_ID,
      ok: true,
      result: { accepted: true },
    }))
    expect(invoke).toHaveBeenCalledOnce()
  })

  it('closes without dispatch for bad authentication and malformed requests', async () => {
    const badAuth = pair()
    const invoke = vi.fn<BridgeRequestHandler['invoke']>()
    const handler = { invoke }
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
    expect(invoke).not.toHaveBeenCalled()
  })

  it('closes an oversized message before dispatch', async () => {
    const connection = pair()
    const invoke = vi.fn<BridgeRequestHandler['invoke']>()
    const handler = { invoke }
    new BridgeLineConnection(connection.server, 'token', handler)
    const outputClosed = closed(connection.client)
    connection.client.write(`${HELLO}\n`)
    connection.client.write('x'.repeat(BRIDGE_MAX_MESSAGE_BYTES + 1))
    await outputClosed
    expect(invoke).not.toHaveBeenCalled()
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
    expect(jsonObject(response)).toEqual({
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

  it('accepts CRLF framing and replies to sequential requests in order', async () => {
    const connection = pair()
    const invoke = vi.fn<BridgeRequestHandler['invoke']>(async (request: BridgeRequest) => ({
      method: request.method,
    }))
    const handler: BridgeRequestHandler = { invoke }
    new BridgeLineConnection(connection.server, 'token', handler)
    const output = lines(connection.client)
    const cancel = JSON.stringify({
      type: 'request',
      requestId: 'c2f9bd5e-3df4-4a0a-9dc1-45c7995df0bf',
      method: 'bridge.cancelOperation',
      params: { bridgeSessionId: 'session-1', target: 'login', reason: 'USER_CANCELLED' },
    })

    connection.client.write(`${HELLO}\r\n${REQUEST}\r\n${cancel}\n`)

    expect(jsonObject(await output.next()).result).toEqual({ method: 'bridge.closeBrowser' })
    expect(jsonObject(await output.next()).result).toEqual({ method: 'bridge.cancelOperation' })
  })

  it('closes empty lines, schema-invalid JSON, unexpected handler errors, and unencodable results', async () => {
    for (const payload of ['', '{}']) {
      const connection = pair()
      const invoke = vi.fn<BridgeRequestHandler['invoke']>()
      const handler = { invoke }
      new BridgeLineConnection(connection.server, 'token', handler)
      const done = closed(connection.client)
      connection.client.write(`${HELLO}\n${payload}\n`)
      await done
      expect(invoke).not.toHaveBeenCalled()
    }

    const unexpected = pair()
    new BridgeLineConnection(unexpected.server, 'token', {
      invoke: async () => {
        throw new Error('unexpected')
      },
    })
    const unexpectedClosed = closed(unexpected.client)
    unexpected.client.write(`${HELLO}\n${REQUEST}\n`)
    await unexpectedClosed

    const circular = pair()
    new BridgeLineConnection(circular.server, 'token', {
      invoke: async () => 1n,
    })
    const circularClosed = closed(circular.client)
    circular.client.write(`${HELLO}\n${REQUEST}\n`)
    await circularClosed
  })

  it('handles non-Buffer chunks, partial end frames, socket errors, and close during an in-flight request', async () => {
    const stringChunk = pair()
    const invoke = vi.fn<BridgeRequestHandler['invoke']>(async () => ({ ok: true }))
    const handler = { invoke }
    new BridgeLineConnection(stringChunk.server, 'token', handler)
    const output = lines(stringChunk.client)
    stringChunk.server.emit('data', `${HELLO}\n${REQUEST}\n`)
    await output.next()
    expect(invoke).toHaveBeenCalledOnce()

    const partial = pair()
    new BridgeLineConnection(partial.server, 'token', handler)
    const partialClosed = closed(partial.client)
    partial.server.emit('data', 'partial')
    partial.server.emit('end')
    await partialClosed

    const emptyEnd = pair()
    new BridgeLineConnection(emptyEnd.server, 'token', handler)
    emptyEnd.server.emit('end')
    emptyEnd.server.emit('data', `${HELLO}\n${REQUEST}\n`)
    expect(invoke).toHaveBeenCalled()

    const failed = pair()
    const failedInvoke = vi.fn<BridgeRequestHandler['invoke']>()
    const failedHandler = { invoke: failedInvoke }
    new BridgeLineConnection(failed.server, 'token', failedHandler)
    failed.server.emit('error', new Error('socket failed'))
    failed.server.emit('data', `${HELLO}\n${REQUEST}\n`)
    expect(failedInvoke).not.toHaveBeenCalled()

    const pending = pair()
    const invoked = Promise.withResolvers<undefined>()
    const result = Promise.withResolvers<unknown>()
    new BridgeLineConnection(pending.server, 'token', {
      invoke: async () => {
        invoked.resolve(undefined)
        return await result.promise
      },
    })
    pending.client.write(`${HELLO}\n${REQUEST}\n`)
    await invoked.promise
    pending.client.destroy()
    pending.server.emit('close')
    result.resolve({ late: true })
    await new Promise(resolve => setTimeout(resolve, 0))
  })

  it('closes when a complete newline-terminated message exceeds the byte limit', async () => {
    const connection = pair()
    const invoke = vi.fn<BridgeRequestHandler['invoke']>()
    const handler = { invoke }
    new BridgeLineConnection(connection.server, 'token', handler)
    const outputClosed = closed(connection.client)
    connection.client.write(`${HELLO}\n${'x'.repeat(BRIDGE_MAX_MESSAGE_BYTES + 1)}\n`)
    await outputClosed
    expect(invoke).not.toHaveBeenCalled()
  })
})

describe('NamedPipeServer', () => {
  function transport() {
    let accept: ((socket: Duplex) => void) | undefined
    const listen = vi.fn(async (_pipeName: string, onConnection: (socket: Duplex) => void) => {
      accept = onConnection
    })
    const stopAccepting = vi.fn()
    const close = vi.fn(async () => {})
    const value: NamedPipeTransport = { listen, stopAccepting, close }
    return {
      value,
      listen,
      stopAccepting,
      close,
      connect(socket: Duplex) {
        accept?.(socket)
      },
    }
  }

  it('uses current-user defaults, rejects duplicate starts, and can close before start', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-bridge-default-discovery-'))
    const previous = process.env.LOCALAPPDATA
    process.env.LOCALAPPDATA = root
    try {
      const fakeTransport = transport()
      const server = new NamedPipeServer({
        handler: { invoke: async () => undefined },
        transport: fakeTransport.value,
      })
      const discovery = await server.start()
      expect(discovery.pipeName).toMatch(/^\\\\\.\\pipe\\dsh-ecom-agent-bridge-/u)
      expect(discovery.authToken).toMatch(/^[A-Za-z0-9_-]{43}$/u)
      await expect(readFile(join(root, 'ecom-chrom-bridge', 'dsh-bridge.json'), 'utf8'))
        .resolves.toContain(discovery.authToken)
      await expect(server.start()).rejects.toMatchObject({ code: 'BRIDGE_SERVER_ERROR' })
      await server.close()

      const neverStarted = transport()
      await new NamedPipeServer({
        handler: { invoke: async () => undefined },
        transport: neverStarted.value,
      }).close()
      expect(neverStarted.close).toHaveBeenCalledOnce()
    } finally {
      if (previous === undefined) delete process.env.LOCALAPPDATA
      else process.env.LOCALAPPDATA = previous
      await rm(root, { recursive: true, force: true })
    }
  })

  it('rejects construction without LOCALAPPDATA and closes a transport when discovery publication fails', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-bridge-discovery-failure-'))
    const discoveryPath = join(root, 'discovery-is-directory')
    await mkdir(discoveryPath)
    const fakeTransport = transport()
    try {
      await expect(new NamedPipeServer({
        handler: { invoke: async () => undefined },
        discoveryFile: discoveryPath,
        transport: fakeTransport.value,
      }).start()).rejects.toThrow()
      expect(fakeTransport.close).toHaveBeenCalledOnce()

      const previous = process.env.LOCALAPPDATA
      delete process.env.LOCALAPPDATA
      try {
        expect(() => new NamedPipeServer({
          handler: { invoke: async () => undefined },
        })).toThrow(expect.objectContaining({ code: 'BRIDGE_SERVER_ERROR' }))
      } finally {
        if (previous !== undefined) process.env.LOCALAPPDATA = previous
      }
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('rejects connections after stopAccepting and preserves a discovery file replaced by another owner', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-bridge-discovery-owner-'))
    const discoveryFile = join(root, 'dsh-bridge.json')
    const fakeTransport = transport()
    const server = new NamedPipeServer({
      handler: { invoke: async () => undefined },
      discoveryFile,
      authToken: 'owned-token',
      transport: fakeTransport.value,
    })
    try {
      await server.start()
      server.stopAccepting()
      const socket = Object.assign(Object.create(null) as Duplex, { destroy: vi.fn() })
      fakeTransport.connect(socket)
      expect(socket.destroy).toHaveBeenCalledOnce()

      await writeFile(discoveryFile, JSON.stringify({
        protocolVersion: 1,
        pipeName: 'other',
        authToken: 'other-token',
        pid: 2,
        startedAt: '2026-12-16T10:00:00.000Z',
      }))
      await server.close()
      await expect(readFile(discoveryFile, 'utf8')).resolves.toContain('other-token')

      const missingRoot = await mkdtemp(join(tmpdir(), 'dsh-bridge-discovery-missing-'))
      const missingFile = join(missingRoot, 'dsh-bridge.json')
      const missingTransport = transport()
      const missing = new NamedPipeServer({
        handler: { invoke: async () => undefined },
        discoveryFile: missingFile,
        transport: missingTransport.value,
      })
      try {
        await missing.start()
        await rm(missingFile)
        await missing.close()
      } finally {
        await missing.close()
        await rm(missingRoot, { recursive: true, force: true })
      }

      const invalidRoot = await mkdtemp(join(tmpdir(), 'dsh-bridge-discovery-invalid-'))
      const invalidFile = join(invalidRoot, 'dsh-bridge.json')
      const invalid = new NamedPipeServer({
        handler: { invoke: async () => undefined },
        discoveryFile: invalidFile,
        transport: transport().value,
      })
      try {
        await invalid.start()
        await writeFile(invalidFile, '{invalid')
        await expect(invalid.close()).rejects.toBeInstanceOf(SyntaxError)
      } finally {
        await rm(invalidRoot, { recursive: true, force: true })
      }
    } finally {
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('reassembles a frame split across Buffer chunks', async () => {
    const connection = pair()
    const invoke = vi.fn<BridgeRequestHandler['invoke']>(async () => ({ ok: true }))
    const handler: BridgeRequestHandler = { invoke }
    new BridgeLineConnection(connection.server, 'token', handler)
    const output = lines(connection.client)
    const frame = `${HELLO}\n${REQUEST}\n`

    connection.client.write(frame.slice(0, 12))
    connection.client.write(frame.slice(12))

    expect(jsonObject(await output.next()).ok).toBe(true)
  })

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
      expect(jsonObject(await readFile(discoveryFile, 'utf8'))).toEqual(discovery)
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

      expect(jsonObject(await output.next())).toEqual({
        type: 'response',
        requestId: REQUEST_ID,
        ok: true,
        result: { method: 'bridge.closeBrowser' },
      })
      const socketClosed = closed(socket)
      server.stopAccepting()
      server.stopAccepting()
      await server.close()
      await socketClosed
      await expect(readFile(discoveryFile, 'utf8')).rejects.toThrow()
    } finally {
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  })
})
