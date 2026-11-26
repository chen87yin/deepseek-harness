import { expect, it, vi } from 'vitest'
import type { AttachmentId, FileAttachmentRef } from '@deepseek-ai/dsh-attachment'
import { AttachmentError } from '@deepseek-ai/dsh-attachment'
import { brandString } from '@deepseek-ai/dsh-brand'
import { readFileAttachment } from '../src/file-attachment.ts'

const ref: FileAttachmentRef = {
  attachmentId: brandString<AttachmentId>(`sha256:${'a'.repeat(64)}`),
  name: 'generated-video.mp4',
  bytes: 3,
}

function reader(chunks: readonly Uint8Array[]) {
  return {
    readFileStream: vi.fn(async function* () {
      yield* chunks
    }),
  }
}

it('reads bounded chunks in order', async () => {
  const attachments = reader([Uint8Array.of(1), Uint8Array.of(2, 3)])
  await expect(readFileAttachment(attachments, ref, 3)).resolves.toEqual(Uint8Array.of(1, 2, 3))
  expect(attachments.readFileStream).toHaveBeenCalledWith(ref)
})

it('refuses a declared size above the ceiling before reading', async () => {
  const attachments = reader([])
  await expect(readFileAttachment(attachments, { ...ref, bytes: 4 }, 3)).rejects.toMatchObject({
    name: 'AttachmentError',
    code: 'ATTACHMENT_TOO_LARGE',
  })
  expect(attachments.readFileStream).not.toHaveBeenCalled()
})

it('stops a stream that crosses the ceiling', async () => {
  const attachments = reader([Uint8Array.of(1, 2), Uint8Array.of(3, 4)])
  await expect(readFileAttachment(attachments, ref, 3)).rejects.toMatchObject({
    name: 'AttachmentError',
    code: 'ATTACHMENT_TOO_LARGE',
  })
})

it('rejects a completed stream whose byte length disagrees with its reference', async () => {
  await expect(readFileAttachment(reader([Uint8Array.of(1, 2)]), ref, 3)).rejects.toMatchObject({
    name: 'AttachmentError',
    code: 'ATTACHMENT_CORRUPT',
  })
})

it('preserves storage errors', async () => {
  const failure = new AttachmentError('missing', 'ATTACHMENT_NOT_FOUND')
  const attachments = {
    readFileStream: vi.fn(() => ({
      async * [Symbol.asyncIterator](): AsyncIterableIterator<Uint8Array> {
        throw failure
      },
    })),
  }
  await expect(readFileAttachment(attachments, ref, 3)).rejects.toBe(failure)
})
