/** Authenticated streaming response for one generated video attachment. */
import type { AttachmentStore } from '@deepseek-ai/dsh-attachment'
import type { VideoAttachmentRef } from './types.ts'

/** Inclusive byte range within one stored video. */
export interface ByteRange {
  readonly start: number
  readonly end: number
}

/**
 * Browser response headers for one generated video.
 * @param ref - stored video reference.
 * @param range - requested inclusive byte range, or the complete file.
 * @returns headers shared by GET and HEAD.
 */
export function videoResponseHeaders(ref: VideoAttachmentRef, range?: ByteRange): Record<string, string> {
  const length = range === undefined ? ref.bytes : range.end - range.start + 1
  return {
    'content-type': ref.mediaType,
    'content-length': String(length),
    'accept-ranges': 'bytes',
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
    ...range === undefined ? {} : { 'content-range': `bytes ${range.start}-${range.end}/${ref.bytes}` },
  }
}

/**
 * Turn one stored generated video into a browser-native response without
 * collecting the file into a base64 string.
 * @param attachments - mounted durable attachment store.
 * @param ref - generated video reference from the Session log.
 * @param signal - optional request cancellation.
 * @param range - optional inclusive byte range.
 * @returns a response whose body streams the stored bytes in order.
 */
export function readFileResponse(
  attachments: Pick<AttachmentStore, 'readFileStream'>,
  ref: VideoAttachmentRef,
  signal?: AbortSignal,
  range?: ByteRange,
): Response {
  const start = range?.start ?? 0
  const end = range?.end ?? ref.bytes - 1
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const abort = (): void => {
        controller.error(new DOMException('The video request was cancelled.', 'AbortError'))
      }
      signal?.addEventListener('abort', abort, { once: true })
      try {
        let position = 0
        let emitted = 0
        for await (const chunk of attachments.readFileStream(ref, signal)) {
          const chunkStart = position
          const chunkEnd = position + chunk.byteLength - 1
          if (chunkEnd >= start && chunkStart <= end) {
            const from = Math.max(start, chunkStart) - chunkStart
            const to = Math.min(end, chunkEnd) - chunkStart + 1
            controller.enqueue(chunk.subarray(from, to))
            emitted += to - from
          }
          position += chunk.byteLength
          if (position > end) break
        }
        if (emitted !== end - start + 1) throw /* plain-error: A truncated stored file ends the ReadableStream with an error. */ new Error('Stored file ended before the requested range')
        controller.close()
      } catch (error) {
        controller.error(error)
      } finally {
        signal?.removeEventListener('abort', abort)
      }
    },
  })
  return new Response(stream, {
    status: range === undefined ? 200 : 206,
    headers: videoResponseHeaders(ref, range),
  })
}
