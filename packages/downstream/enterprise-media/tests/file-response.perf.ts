import { performance } from 'node:perf_hooks'
import { Context } from '@deepseek-ai/cordis'
import { AttachmentStore, type AttachmentId, type ImageAttachmentRef, type StoredImageAttachment } from '@deepseek-ai/dsh-attachment'
import type { VideoAttachmentRef } from '../src/types.ts'
import { brandString } from '@deepseek-ai/dsh-brand'
import { readFileResponse } from '../src/file-response.ts'

const MiB = 1024 * 1024

class LargeAttachments extends AttachmentStore {
  readonly imageLimits = {
    maxImageBytes: 1, maxImagesPerMessage: 1, maxMessageImageBytes: 1,
    maxImagePixels: 1, maxImageDimension: 1, mediaTypes: ['image/png'] as const,
  }
  size = 0

  override async saveImage(): Promise<ImageAttachmentRef> {
    throw new Error('unused')
  }

  override async readImage(): Promise<StoredImageAttachment> {
    throw new Error('unused')
  }

  override async validateImage(): Promise<void> {}

  override async *readFileStream(): AsyncIterable<Uint8Array> {
    const chunk = Buffer.alloc(MiB, 0x61)
    let remaining = this.size
    while (remaining > 0) {
      const length = Math.min(remaining, chunk.byteLength)
      yield chunk.subarray(0, length)
      remaining -= length
    }
  }
}

async function measure(size: number): Promise<void> {
  globalThis.gc?.()
  const ctx = new Context()
  const attachments = new LargeAttachments(ctx)
  attachments.size = size
  const ref: VideoAttachmentRef = {
    attachmentId: brandString<AttachmentId>('sha256:' + 'a'.repeat(64)),
    name: 'generated-video.mp4',
    bytes: size,
    mediaType: 'video/mp4',
  }
  const before = process.memoryUsage()
  const started = performance.now()
  const response = readFileResponse(attachments, ref)
  const reader = response.body!.getReader()
  let total = 0
  while (true) {
    const result = await reader.read()
    if (result.done) break
    total += result.value.byteLength
  }
  const elapsedMs = performance.now() - started
  const after = process.memoryUsage()
  console.log(JSON.stringify({
    mib: size / MiB,
    elapsedMs: Number(elapsedMs.toFixed(1)),
    receivedMiB: Number((total / MiB).toFixed(1)),
    rssDeltaMiB: Number(((after.rss - before.rss) / MiB).toFixed(1)),
    heapDeltaMiB: Number(((after.heapUsed - before.heapUsed) / MiB).toFixed(1)),
  }))
  await ctx.fiber.dispose()
  globalThis.gc?.()
}

for (const size of [1, 10, 25, 50]) await measure(size * MiB)
