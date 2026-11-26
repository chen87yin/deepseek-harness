/** Downstream Host service for reading durable generated-media files. */
import { Context, Service } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import type { AttachmentId } from '@deepseek-ai/dsh-attachment'
import { brandString } from '@deepseek-ai/dsh-brand'
import type {} from '@deepseek-ai/dsh-client-connection'
import { readFileResponse, videoResponseHeaders, type ByteRange } from './file-response.ts'
import type { VideoAttachmentRef } from './types.ts'

export type { VideoAttachmentRef, VideoMediaType } from './types.ts'

/** Maximum bytes returned by the spike service. */
export interface Config {
  /** Largest generated video the authenticated route will serve, in bytes. */
  maxBytes: number
}

/** Validated service limits. */
export const Config = Schema.object({
  maxBytes: Schema.number().min(1).default(50 * 1024 * 1024),
})

/** Host-side generated-media file server. */
export class EnterpriseMedia extends Service {
  static inject = ['attachments']
  static Config = Config
  private readonly maxBytes: number

  /**
   * @param ctx - Host context with the durable attachment store.
   * @param config - validated playback size limit.
   */
  constructor(ctx: Context, config: Config) {
    super(ctx, 'enterpriseMedia')
    this.maxBytes = config.maxBytes
    ctx.inject(['connection'], (connectionCtx) => {
      connectionCtx.effect(() => connectionCtx.connection.fetch.register({
        path: '/api/enterprise-media',
        methods: ['GET', 'HEAD'],
        requestBody: 'buffered',
        fetch: request => this.serveVideo(request),
      }), 'enterprise-media: video route')
    })
  }

  private async serveVideo(request: Request): Promise<Response> {
    const ref = videoRefFromRequest(request)
    if (ref === undefined) return new Response('invalid video reference', { status: 400 })
    if (ref.bytes > this.maxBytes) return new Response('video exceeds byte limit', { status: 413 })
    const range = parseByteRange(request.headers.get('range'), ref.bytes)
    if (range === 'invalid') {
      return new Response(null, {
        status: 416,
        headers: { 'content-range': `bytes */${ref.bytes}` },
      })
    }
    if (request.method === 'HEAD') {
      return new Response(null, {
        status: range === undefined ? 200 : 206,
        headers: videoResponseHeaders(ref, range),
      })
    }
    return readFileResponse(this.ctx.attachments, ref, request.signal, range)
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    enterpriseMedia: EnterpriseMedia
  }
}

function videoRefFromRequest(request: Request): VideoAttachmentRef | undefined {
  const params = new URL(request.url).searchParams
  const id = params.get('id')
  const name = params.get('name')
  const bytes = Number(params.get('bytes'))
  const mediaType = params.get('mediaType')
  if (id === null || !/^sha256:[a-f0-9]{64}$/u.test(id)
    || name === null || name.length === 0
    || !Number.isSafeInteger(bytes) || bytes < 0
    || (mediaType !== 'video/mp4' && mediaType !== 'video/webm')) return undefined
  return {
    attachmentId: brandString<AttachmentId>(id),
    name,
    bytes,
    mediaType,
  }
}

function parseByteRange(header: string | null, size: number): ByteRange | 'invalid' | undefined {
  if (header === null) return undefined
  const match = /^bytes=(\d+)-(\d*)$/u.exec(header.trim())
  if (match === null) return 'invalid'
  const start = Number(match[1])
  const end = match[2] === '' ? size - 1 : Number(match[2])
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)
    || start < 0 || start > end || end >= size) return 'invalid'
  return { start, end }
}

export default EnterpriseMedia
