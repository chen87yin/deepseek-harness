import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { AttachmentStore, type AttachmentId, type ImageAttachmentRef, type StoredImageAttachment } from '@deepseek-ai/dsh-attachment'
import type { VideoAttachmentRef } from '../src/types.ts'
import { brandString } from '@deepseek-ai/dsh-brand'
import { readFileResponse } from '../src/file-response.ts'

const ref: VideoAttachmentRef = {
  attachmentId: brandString<AttachmentId>('sha256:' + 'b'.repeat(64)),
  name: 'generated-video.mp4',
  bytes: 3,
  mediaType: 'video/mp4',
}

class TestAttachments extends AttachmentStore {
  readonly imageLimits = {
    maxImageBytes: 1, maxImagesPerMessage: 1, maxMessageImageBytes: 1,
    maxImagePixels: 1, maxImageDimension: 1, mediaTypes: ['image/png'] as const,
  }

  override async saveImage(): Promise<ImageAttachmentRef> {
    throw new Error('unused')
  }

  override async readImage(): Promise<StoredImageAttachment> {
    throw new Error('unused')
  }

  override async validateImage(): Promise<void> {}

  override async *readFileStream(): AsyncIterable<Uint8Array> {
    yield Uint8Array.of(1)
    yield Uint8Array.of(2, 3)
  }
}

describe('readFileResponse', () => {
  it('serves the exact file bytes with video headers', async () => {
    const response = readFileResponse(new TestAttachments(new Context()), ref)
    expect(response.headers.get('content-type')).toBe('video/mp4')
    expect(response.headers.get('content-length')).toBe('3')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(Uint8Array.of(1, 2, 3))
  })

  it('serves a byte range with partial-content metadata', async () => {
    const response = readFileResponse(
      new TestAttachments(new Context()),
      ref,
      undefined,
      { start: 1, end: 2 },
    )
    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe('bytes 1-2/3')
    expect(response.headers.get('content-length')).toBe('2')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(Uint8Array.of(2, 3))
  })
})
