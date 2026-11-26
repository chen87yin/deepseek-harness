import { afterEach, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import { AttachmentStore, type AttachmentId, type ImageAttachmentRef, type StoredImageAttachment } from '@deepseek-ai/dsh-attachment'
import { brandString } from '@deepseek-ai/dsh-brand'
import EnterpriseMedia from '../src/index.ts'

const roots: Context[] = []

afterEach(async () => {
  for (const root of roots.splice(0)) await root.fiber.dispose()
})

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

it('serves a stored video through the authenticated Connection route', async () => {
  const ctx = new Context()
  roots.push(ctx)
  await ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
  await ctx.plugin(Connection)
  const attachments = await ctx.plugin(TestAttachments)
  const media = await ctx.plugin(EnterpriseMedia, { maxBytes: 3 })
  const peer = ctx.connection.createPeer({ principal: { kind: 'owner' } })
  ctx.connection.authentication.register({ authenticate: () => peer })

  const id = brandString<AttachmentId>('sha256:' + 'c'.repeat(64))
  const url = new URL(`${ctx.webServer.getOrigin()}/api/enterprise-media`)
  url.searchParams.set('id', id)
  url.searchParams.set('name', 'generated-video.mp4')
  url.searchParams.set('bytes', '3')
  url.searchParams.set('mediaType', 'video/mp4')

  const response = await fetch(url)
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('video/mp4')
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(Uint8Array.of(1, 2, 3))

  await media.dispose()
  await attachments.dispose()
})
