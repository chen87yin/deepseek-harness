/** Bounded reads for generated file attachments served back to the Web client. */
import { AttachmentError } from '@deepseek-ai/dsh-attachment'
import type { FileAttachmentRef } from '@deepseek-ai/dsh-attachment'

interface FileAttachmentReader {
  readFileStream(
    ref: FileAttachmentRef,
    signal?: AbortSignal,
  ): AsyncIterable<Uint8Array>
}

/**
 * Read one verified generated file into browser-transferable bytes.
 * @param attachments - mounted durable attachment provider.
 * @param ref - generated file reference from a tool result.
 * @param maximum - inclusive byte ceiling for the complete file.
 * @returns verified file bytes in source order.
 * @throws AttachmentError when the reference exceeds the ceiling, storage fails, or its byte length disagrees.
 */
export async function readFileAttachment(
  attachments: FileAttachmentReader,
  ref: FileAttachmentRef,
  maximum: number,
): Promise<Uint8Array> {
  if (ref.bytes > maximum) {
    throw new AttachmentError('Generated file exceeds the playback byte limit.', 'ATTACHMENT_TOO_LARGE')
  }
  const chunks: Uint8Array[] = []
  let bytes = 0
  for await (const chunk of attachments.readFileStream(ref)) {
    bytes += chunk.byteLength
    if (bytes > maximum) {
      throw new AttachmentError('Generated file exceeds the playback byte limit.', 'ATTACHMENT_TOO_LARGE')
    }
    chunks.push(chunk)
  }
  if (bytes !== ref.bytes) {
    throw new AttachmentError('Stored file byte length does not match its reference.', 'ATTACHMENT_CORRUPT')
  }
  const data = new Uint8Array(bytes)
  let offset = 0
  for (const chunk of chunks) {
    data.set(chunk, offset)
    offset += chunk.byteLength
  }
  return data
}
