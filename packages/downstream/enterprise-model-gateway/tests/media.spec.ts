import { Buffer } from 'node:buffer'
import { describe, expect, it, vi } from 'vitest'
import { fetchGatewayImageEdits, fetchGatewayImages, readBoundedImageBytes } from '../src/media.ts'

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWNgZGIGAAAOAAeCcsnOAAAAAElFTkSuQmCC'

function input(overrides: Partial<Parameters<typeof fetchGatewayImages>[0]> = {}) {
  return {
    baseUrl: 'https://gateway.example.test/v1',
    apiKey: 'gateway-key',
    model: 'image-model',
    prompt: 'A red square',
    timeoutMs: 10_000,
    ...overrides,
  }
}

function requestUrl(input: string | URL | Request): string {
  return input instanceof Request ? input.url : input.toString()
}

function requestBody(init: RequestInit | undefined): unknown {
  if (typeof init?.body !== 'string') throw new Error('expected a JSON string request body')
  return JSON.parse(init.body)
}

describe('enterprise gateway image editing', () => {
  it('posts source images and edit controls as multipart form data', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      expect(requestUrl(url)).toBe('https://gateway.example.test/v1/images/edits')
      expect(init).toMatchObject({
        method: 'POST',
        redirect: 'error',
        headers: { authorization: 'Bearer gateway-key', accept: 'application/json' },
      })
      expect(new Headers(init?.headers).get('content-type')).toBeNull()
      expect(init?.body).toBeInstanceOf(FormData)
      const form = init?.body as FormData
      expect(form.get('model')).toBe('image-model')
      expect(form.get('prompt')).toBe('Make the square blue')
      expect(form.get('size')).toBe('1024x1024')
      const files = form.getAll('image')
      expect(files).toHaveLength(2)
      expect(files[0]).toBeInstanceOf(Blob)
      expect((files[0] as Blob).type).toBe('image/png')
      expect(files[1]).toBeInstanceOf(Blob)
      expect((files[1] as Blob).type).toBe('image/jpeg')
      return Response.json({ data: [{ b64_json: PNG }] })
    })
    await expect(fetchGatewayImageEdits({
      ...input({ size: '1024x1024' }),
      prompt: 'Make the square blue',
      images: [
        { data: Buffer.from(PNG, 'base64'), mediaType: 'image/png', name: 'source.png' },
        { data: Uint8Array.of(0xff, 0xd8, 0xff), mediaType: 'image/jpeg' },
      ],
    }, fetchMock)).resolves.toMatchObject([{ mediaType: 'image/png' }])
  })

  it('rejects an edit without source images before sending a request', async () => {
    const fetchMock = vi.fn<typeof fetch>()
    await expect(fetchGatewayImageEdits({ ...input(), images: [] }, fetchMock))
      .rejects.toMatchObject({ code: 'MEDIA_REJECTED' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('enterprise gateway image generation', () => {
  it('posts the selected model and decodes base64 images', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      expect(init).toMatchObject({
        method: 'POST',
        redirect: 'error',
        headers: {
          authorization: 'Bearer gateway-key',
          'content-type': 'application/json',
          accept: 'application/json',
        },
      })
      expect(requestBody(init)).toEqual({
        model: 'image-model', prompt: 'A red square', size: '1024x1024',
      })
      return Response.json({ data: [{ b64_json: PNG, revised_prompt: 'A precise red square' }] })
    })
    await expect(fetchGatewayImages(input({ size: '1024x1024' }), fetchMock)).resolves.toMatchObject([{
      mediaType: 'image/png',
      revisedPrompt: 'A precise red square',
      data: Uint8Array.from(Buffer.from(PNG, 'base64')),
    }])
  })

  it('accepts a base64 data URI and omits size when the caller provides no default', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      expect(requestBody(init)).toEqual({ model: 'image-model', prompt: 'A red square' })
      return Response.json({ data: [{ b64_json: `data:image/png;base64,${PNG}` }] })
    })
    await expect(fetchGatewayImages(input(), fetchMock)).resolves.toMatchObject([{ mediaType: 'image/png' }])
  })

  it('downloads HTTPS result URLs without forwarding the gateway key', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      if (requestUrl(url).includes('/images/generations')) {
        return Response.json({ data: [{ url: 'https://cdn.example.test/generated.png' }] })
      }
      expect(requestUrl(url)).toBe('https://cdn.example.test/generated.png')
      expect(init).toMatchObject({ redirect: 'error' })
      expect(init?.headers).toBeUndefined()
      return new Response(Buffer.from(PNG, 'base64'), {
        headers: { 'content-type': 'image/png' },
      })
    })
    await expect(fetchGatewayImages(input(), fetchMock)).resolves.toMatchObject([{ mediaType: 'image/png' }])
  })

  it.each([
    [400, 'MEDIA_REJECTED'],
    [401, 'GATEWAY_AUTH'],
    [403, 'DISABLED'],
    [502, 'MEDIA_UNAVAILABLE'],
  ] as const)('maps HTTP %s to %s', async (status, code) => {
    await expect(fetchGatewayImages(input(), vi.fn<typeof fetch>(async () => new Response(null, { status }))))
      .rejects.toMatchObject({ name: 'EnterpriseGatewayError', code })
  })

  it.each([
    ['non-JSON', new Response('not json')],
    ['empty image data', Response.json({ data: [] })],
    ['empty data URI', Response.json({ data: [{ b64_json: 'data:image/png;base64,' }] })],
    ['invalid base64', Response.json({ data: [{ b64_json: '***' }] })],
    ['short unsupported image bytes', Response.json({ data: [{ b64_json: Buffer.from('x').toString('base64') }] })],
    ['unsupported image bytes', Response.json({ data: [{ b64_json: Buffer.from('plain text').toString('base64') }] })],
    ['insecure result URL', Response.json({ data: [{ url: 'http://cdn.example.test/image.png' }] })],
  ])('rejects %s', async (_label, response) => {
    await expect(fetchGatewayImages(input(), vi.fn<typeof fetch>(async () => response)))
      .rejects.toMatchObject({ name: 'EnterpriseGatewayError', code: 'MEDIA_RESPONSE_INVALID' })
  })

  it('rejects a result URL carrying credentials', async () => {
    await expect(fetchGatewayImages(input(), vi.fn<typeof fetch>(async () => Response.json({
      data: [{ url: 'https://user:secret@cdn.example.test/image.png' }],
    })))).rejects.toMatchObject({ code: 'MEDIA_RESPONSE_INVALID' })
  })

  it('reports transport failures for the generation request and result download', async () => {
    await expect(fetchGatewayImages(input(), vi.fn<typeof fetch>(async () => {
      throw new TypeError('offline')
    }))).rejects.toMatchObject({ code: 'MEDIA_UNAVAILABLE' })
    const downloadFailure = vi.fn<typeof fetch>(async (url: string | URL | Request) => {
      if (requestUrl(url).includes('/images/generations')) {
        return Response.json({ data: [{ url: 'https://cdn.example.test/generated.png' }] })
      }
      throw new TypeError('offline')
    })
    await expect(fetchGatewayImages(input(), downloadFailure)).rejects.toMatchObject({ code: 'MEDIA_UNAVAILABLE' })
  })

  it('reports a result-download HTTP failure without exposing its body', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url: string | URL | Request) => {
      if (requestUrl(url).includes('/images/generations')) {
        return Response.json({ data: [{ url: 'https://cdn.example.test/generated.png' }] })
      }
      return new Response('private upstream detail', { status: 503 })
    })
    await expect(fetchGatewayImages(input(), fetchMock))
      .rejects.toMatchObject({ code: 'MEDIA_UNAVAILABLE', message: 'Generated image download returned HTTP 503' })
  })

  it('propagates caller cancellation', async () => {
    const controller = new AbortController()
    controller.abort(new DOMException('cancelled', 'AbortError'))
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      init?.signal?.throwIfAborted()
      return Response.json({ data: [{ b64_json: PNG }] })
    })
    await expect(fetchGatewayImages(input({ signal: controller.signal }), fetchMock))
      .rejects.toMatchObject({ name: 'AbortError' })
  })

  it('reports the generation deadline as a stable media timeout', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => { reject(new Error('request timed out')) }, { once: true })
    }))
    await expect(fetchGatewayImages(input({ timeoutMs: 1 }), fetchMock))
      .rejects.toMatchObject({ name: 'EnterpriseGatewayError', code: 'MEDIA_TIMEOUT' })
  })

  it('maps a failed result body stream to a media failure', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url: string | URL | Request) => {
      if (requestUrl(url).includes('/images/generations')) {
        return Response.json({ data: [{ url: 'https://cdn.example.test/generated.png' }] })
      }
      return new Response(new ReadableStream({
        pull(controller) {
          controller.error(new Error('download stream failed'))
        },
      }))
    })
    await expect(fetchGatewayImages(input(), fetchMock))
      .rejects.toMatchObject({ code: 'MEDIA_UNAVAILABLE' })
  })

  it('rejects bounded generation and download bodies through their media errors', async () => {
    await expect(fetchGatewayImages(
      input(),
      vi.fn<typeof fetch>(async () => Response.json({ data: [{ b64_json: PNG }] })),
      { maxResponseBytes: 4 },
    )).rejects.toMatchObject({ code: 'MEDIA_RESPONSE_INVALID' })
    const fetchMock = vi.fn<typeof fetch>(async (url: string | URL | Request) => {
      if (requestUrl(url).includes('/images/generations')) {
        return Response.json({ data: [{ url: 'https://cdn.example.test/generated.png' }] })
      }
      return new Response(Buffer.from(PNG, 'base64'), { headers: { 'content-length': '100' } })
    })
    await expect(fetchGatewayImages(input(), fetchMock, { maxImageBytes: 4 }))
      .rejects.toMatchObject({ code: 'MEDIA_RESPONSE_INVALID' })
  })

  it('maps a failed generation response stream to a media failure', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(new ReadableStream({
      pull(controller) {
        controller.error(new Error('response stream failed'))
      },
    })))
    await expect(fetchGatewayImages(input(), fetchMock))
      .rejects.toMatchObject({ code: 'MEDIA_UNAVAILABLE' })
  })

  it('recognizes each image format accepted by attachment storage', async () => {
    const images = [
      { bytes: Buffer.from('89504e470d0a1a0a', 'hex'), mediaType: 'image/png' },
      { bytes: Buffer.from('ffd8ff', 'hex'), mediaType: 'image/jpeg' },
      { bytes: Buffer.from('474946383961', 'hex'), mediaType: 'image/gif' },
      { bytes: Buffer.from('524946460000000057454250', 'hex'), mediaType: 'image/webp' },
    ] as const
    for (const image of images) {
      const response = Response.json({ data: [{ b64_json: image.bytes.toString('base64') }] })
      await expect(fetchGatewayImages(input(), vi.fn<typeof fetch>(async () => response)))
        .resolves.toMatchObject([{ mediaType: image.mediaType }])
    }
  })

  it('rejects a decoded image above the configured image-byte ceiling', async () => {
    await expect(fetchGatewayImages(
      input(),
      vi.fn<typeof fetch>(async () => Response.json({ data: [{ b64_json: PNG }] })),
      { maxImageBytes: 4 },
    )).rejects.toMatchObject({ code: 'MEDIA_RESPONSE_INVALID' })
  })

  it('enforces declared, null, streamed, and failed bounded response bodies', async () => {
    await expect(readBoundedImageBytes(Response.json({ data: [] }, {
      headers: { 'content-length': '100' },
    }), 10)).rejects.toMatchObject({ code: 'MEDIA_RESPONSE_INVALID' })
    await expect(readBoundedImageBytes(new Response(null), 10))
      .rejects.toMatchObject({ code: 'MEDIA_RESPONSE_INVALID' })
    const oversized = new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]))
        controller.close()
      },
    }))
    await expect(readBoundedImageBytes(oversized, 2)).rejects.toMatchObject({ code: 'MEDIA_RESPONSE_INVALID' })
    const failed = new Response(new ReadableStream({
      pull(controller) {
        controller.error(new Error('stream failed'))
      },
    }))
    await expect(readBoundedImageBytes(failed, 10)).rejects.toThrow('stream failed')
  })
})
