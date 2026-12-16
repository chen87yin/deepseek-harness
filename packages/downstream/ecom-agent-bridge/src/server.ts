/** Windows Named Pipe protocol framing, authentication, and discovery publication. */

import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import { createServer, type Server, type Socket } from 'node:net'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { HarnessError } from '@deepseek-ai/dsh-error'
import { z } from 'zod'
import { BridgeError } from './error.ts'
import {
  BridgeHelloSchema,
  BridgeRequestSchema,
  type BridgeRequest,
} from './protocol.ts'

/** Largest accepted UTF-8 JSON line excluding its terminating newline. */
export const BRIDGE_MAX_MESSAGE_BYTES = 1024 * 1024

/** Failure to publish or operate the local bridge Named Pipe server. */
export class BridgeServerError extends HarnessError {
  /**
   * @param message - non-secret server diagnostic.
   * @param options - preserved internal cause.
   */
  constructor(message: string, options?: ErrorOptions) {
    super(message, 'BRIDGE_SERVER_ERROR', options)
  }
}

/** Discovery record consumed by the local caller. */
export interface BridgeDiscovery {
  /** Protocol version accepted by the pipe server. */
  protocolVersion: 1
  /** Current-user named pipe path. */
  pipeName: string
  /** Random credential that authenticates one local caller. */
  authToken: string
  /** Owning DSH process id. */
  pid: number
  /** Time this pipe server started, in ISO-8601 form. */
  startedAt: string
}

const DiscoverySchema = z.object({
  protocolVersion: z.literal(1),
  pipeName: z.string().min(1),
  authToken: z.string().min(1),
  pid: z.number().int().positive(),
  startedAt: z.iso.datetime({ offset: true }),
}).strict()

/** Service that can execute one authenticated request and return its method result. */
export interface BridgeRequestHandler {
  /** Execute one strict protocol request. */
  invoke(request: BridgeRequest): Promise<unknown>
}

function sameSecret(left: string, right: string): boolean {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** One authenticated line-oriented request connection. */
export class BridgeLineConnection {
  private authenticated = false
  private buffered: Buffer = Buffer.alloc(0)
  private work = Promise.resolve()
  private closed = false

  /**
   * @param socket - connected stream for one caller.
   * @param authToken - token expected in the first hello message.
   * @param handler - runtime invoked only after valid authentication and validation.
   */
  constructor(
    private readonly socket: Duplex,
    private readonly authToken: string,
    private readonly handler: BridgeRequestHandler,
  ) {
    socket.on('data', (chunk: Buffer | string) => {
      this.accept(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    })
    socket.on('end', () => {
      if (this.buffered.length > 0) this.destroy()
    })
    socket.on('error', () => {
      this.closed = true
    })
    socket.on('close', () => {
      this.closed = true
    })
  }

  private accept(chunk: Buffer): void {
    if (this.closed) return
    this.buffered = this.buffered.length === 0 ? chunk : Buffer.concat([this.buffered, chunk])
    while (this.buffered.length > 0) {
      const newline = this.buffered.indexOf(0x0a)
      if (newline < 0) {
        if (this.buffered.length > BRIDGE_MAX_MESSAGE_BYTES) this.destroy()
        return
      }
      const lineLength = newline > 0 && this.buffered[newline - 1] === 0x0d ? newline - 1 : newline
      if (lineLength > BRIDGE_MAX_MESSAGE_BYTES) {
        this.destroy()
        return
      }
      const line = this.buffered.subarray(0, lineLength).toString('utf8')
      this.buffered = this.buffered.subarray(newline + 1)
      /* v8 ignore next 3 -- process handles every expected failure; this catch contains an unexpected defect. */
      this.work = this.work.then(() => this.process(line)).catch(() => {
        this.destroy()
      })
    }
  }

  private async process(line: string): Promise<void> {
    if (this.closed || line.length === 0) {
      this.destroy()
      return
    }
    let raw: unknown
    try {
      raw = JSON.parse(line)
    } catch (_invalidJson) {
      this.destroy()
      return
    }
    if (!this.authenticated) {
      const hello = BridgeHelloSchema.safeParse(raw)
      if (!hello.success || !sameSecret(hello.data.authToken, this.authToken)) {
        this.destroy()
        return
      }
      this.authenticated = true
      return
    }
    const parsed = BridgeRequestSchema.safeParse(raw)
    if (!parsed.success) {
      this.destroy()
      return
    }
    try {
      const result = await this.handler.invoke(parsed.data)
      this.write({
        type: 'response',
        requestId: parsed.data.requestId,
        ok: true,
        result,
      })
    } catch (error) {
      if (!(error instanceof BridgeError)) {
        this.destroy()
        return
      }
      this.write({
        type: 'response',
        requestId: parsed.data.requestId,
        ok: false,
        error: {
          code: error.code,
          message: error.message,
        },
      })
    }
  }

  private write(value: unknown): void {
    if (this.closed) return
    this.socket.write(`${JSON.stringify(value)}\n`)
  }

  private destroy(): void {
    if (this.closed) return
    this.closed = true
    this.socket.destroy()
  }
}

/** Listener operations hidden behind one Windows Named Pipe adapter. */
export interface NamedPipeTransport {
  /** Stop accepting new connections while preserving existing ones. */
  stopAccepting(): void
  /** Destroy remaining connections and await listener closure. */
  close(): Promise<void>
  /** Create the named pipe and hand every accepted socket to the protocol. */
  listen(pipeName: string, onConnection: (socket: Duplex) => void): Promise<void>
}

class NodeNamedPipeTransport implements NamedPipeTransport {
  private server: Server | undefined
  private closing: Promise<void> | undefined
  private readonly sockets = new Set<Socket>()

  async listen(pipeName: string, onConnection: (socket: Duplex) => void): Promise<void> {
    const server = createServer((socket) => {
      this.sockets.add(socket)
      socket.once('close', () => this.sockets.delete(socket))
      onConnection(socket)
    })
    this.server = server
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(pipeName, () => {
        server.off('error', reject)
        resolve()
      })
    })
  }

  stopAccepting(): void {
    if (this.server === undefined || this.closing !== undefined) return
    const server = this.server
    this.closing = new Promise((resolve) => {
      server.close(() => {
        resolve()
      })
    })
  }

  async close(): Promise<void> {
    this.stopAccepting()
    for (const socket of this.sockets) socket.destroy()
    await this.closing
    this.server = undefined
  }
}

/** Options for one bridge Named Pipe server instance. */
export interface NamedPipeServerOptions {
  /** Runtime that executes authenticated requests. */
  handler: BridgeRequestHandler
  /** Discovery file written atomically for the local caller. */
  discoveryFile?: string
  /** Optional explicit pipe name for deterministic tests. */
  pipeName?: string
  /** Optional explicit authentication token for deterministic tests. */
  authToken?: string
  /** Optional transport test adapter. */
  transport?: NamedPipeTransport
}

function defaultDiscoveryFile(): string {
  const localAppData = process.env.LOCALAPPDATA
  if (localAppData === undefined || localAppData.length === 0) {
    throw new BridgeServerError('LOCALAPPDATA is required to publish the ecom agent bridge discovery file')
  }
  return join(localAppData, 'ecom-chrom-bridge', 'dsh-bridge.json')
}

/** Owns the random pipe identity, authentication token, and discovery publication. */
export class NamedPipeServer {
  private readonly transport: NamedPipeTransport
  private readonly pipeName: string
  private readonly authToken: string
  private readonly discoveryFile: string
  private started = false
  private stopRequested = false
  private discoveryOwned = false

  /** @param options - handler, identity overrides, and discovery path. */
  constructor(private readonly options: NamedPipeServerOptions) {
    this.transport = options.transport ?? new NodeNamedPipeTransport()
    this.pipeName = options.pipeName ?? `\\\\.\\pipe\\dsh-ecom-agent-bridge-${randomUUID()}`
    this.authToken = options.authToken ?? randomBytes(32).toString('base64url')
    this.discoveryFile = options.discoveryFile ?? defaultDiscoveryFile()
  }

  /**
   * Bind the pipe and publish its current-user discovery record.
   * @returns the published discovery record.
   */
  async start(): Promise<BridgeDiscovery> {
    if (this.started) throw new BridgeServerError('bridge pipe server is already started')
    this.stopRequested = false
    await this.transport.listen(this.pipeName, (socket) => {
      if (this.stopRequested) {
        socket.destroy()
        return
      }
      new BridgeLineConnection(socket, this.authToken, this.options.handler)
    })
    this.started = true
    const discovery: BridgeDiscovery = {
      protocolVersion: 1,
      pipeName: this.pipeName,
      authToken: this.authToken,
      pid: process.pid,
      startedAt: new Date().toISOString(),
    }
    try {
      await writeFileAtomic(
        this.discoveryFile,
        `${JSON.stringify(discovery)}\n`,
        { mode: 0o600 },
      )
      this.discoveryOwned = true
      return discovery
    } catch (error) {
      await this.transport.close()
      throw error
    }
  }

  /** Stop accepting new callers while an in-flight operation is cancelled and settled. */
  stopAccepting(): void {
    this.stopRequested = true
    this.transport.stopAccepting()
  }

  /** Destroy remaining connections and remove a discovery file still owned by this instance. */
  async close(): Promise<void> {
    this.stopAccepting()
    await this.transport.close()
    if (this.discoveryOwned) {
      await this.removeOwnedDiscovery()
      this.discoveryOwned = false
    }
    this.started = false
  }

  private async removeOwnedDiscovery(): Promise<void> {
    try {
      const current = DiscoverySchema.parse(JSON.parse(await readFile(this.discoveryFile, 'utf8')))
      if (current.authToken !== this.authToken) return
      await rm(this.discoveryFile, { force: true })
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') return
      throw error
    }
  }
}
