import { Buffer } from 'node:buffer'
import { describe, expect, it, vi } from 'vitest'
import { fetchGatewayVideo } from '../src/video.ts'

const MP4 = Buffer.from('000000186674797069736f6d00000000', 'hex')
const WEBM = Buffer.from('1a45dfa30000000000000000', 'hex')

function input(overrides: Partial<Parameters<typeof fetchGatewayVideo>[0]> = {}) {
  return {
    baseUrl: 'https://gateway.example.test/v1',
    apiKey: 'gateway-key',
    model: 'video-model',
    prompt: 'A red ball rolls across a table',
    timeoutMs: 10_000,
    pollIntervalMs: 100,
    ...overrides,
  }
}

function requestUrl(value: string | URL | Request): string {
  return value instanceof Request ? value.url : value.toString()
}

function requestBody(init: RequestInit | undefined): unknown {
  if (typeof init?.body !== 'string') throw new Error('expected a JSON string request body')
  return JSON.parse(init.body)
}

describe('enterprise gateway video generation', () => {
  it('submits optional controls, polls, and downloads MP4 content with the gateway key', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const target = requestUrl(url)
      if (target === 'https://gateway.example.test/v1/videos') {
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
          model: 'video-model',
          prompt: 'A red ball rolls across a table',
          size: '1280*720',
          seconds: 2,
        })
        return Response.json({ id: 'task-1', status: 'queued' })
      }
      if (target === 'https://gateway.example.test/v1/videos/task-1') {
        return Response.json({ id: 'task-1', status: 'completed' })
      }
      expect(target).toBe('https://gateway.example.test/v1/videos/task-1/content')
      expect(new Headers(init?.headers).get('accept')).toBe('video/*')
      return new Response(MP4)
    })
    await expect(fetchGatewayVideo(input({ size: '1280*720', seconds: 2 }), fetchMock)).resolves.toEqual({
      taskId: 'task-1',
      mediaType: 'video/mp4',
      data: Uint8Array.from(MP4),
    })
  })

  it('accepts task_id aliases, processing states, and WebM content', async () => {
    let polls = 0
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const target = requestUrl(url)
      if (target.endsWith('/videos')) {
        return Response.json({ task_id: 'task-webm', status: 'processing' })
      }
      if (target.endsWith('/videos/task-webm')) {
        polls += 1
        return Response.json({ id: 'task-webm', status: polls === 1 ? 'in_progress' : 'completed' })
      }
      return new Response(WEBM)
    })
    await expect(fetchGatewayVideo(input(), fetchMock)).resolves.toMatchObject({
      taskId: 'task-webm',
      mediaType: 'video/webm',
    })
    expect(polls).toBe(2)
  })

  it.each([
    ['create', 400, 'MEDIA_REJECTED'],
    ['create', 401, 'GATEWAY_AUTH'],
    ['create', 403, 'DISABLED'],
    ['create', 500, 'MEDIA_UNAVAILABLE'],
  ] as const)('maps %s HTTP %s to %s', async (operation, status, code) => {
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      if (operation === 'create' || requestUrl(url).endsWith('/videos')) return new Response(null, { status })
      return Response.json({ id: 'task', status: 'queued' })
    })
    await expect(fetchGatewayVideo(input(), fetchMock)).rejects.toMatchObject({
      name: 'EnterpriseGatewayError',
      code,
    })
  })

  it.each([
    [404, 'MEDIA_UNAVAILABLE'],
    [401, 'GATEWAY_AUTH'],
  ] as const)('maps polling HTTP %s to %s', async (status, code) => {
    const fetchMock = vi.fn<typeof fetch>(async url => requestUrl(url).endsWith('/videos')
      ? Response.json({ id: 'task', status: 'queued' })
      : new Response(null, { status }))
    await expect(fetchGatewayVideo(input(), fetchMock)).rejects.toMatchObject({ code })
  })

  it('reports a failed video task without exposing its body', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ id: 'task', status: 'failed' }))
    await expect(fetchGatewayVideo(input(), fetchMock)).rejects.toMatchObject({
      code: 'MEDIA_FAILED',
      message: 'Video generation ended with status failed',
    })
  })

  it.each([
    ['non-JSON creation', new Response('not json'), 'MEDIA_RESPONSE_INVALID'],
    ['invalid lifecycle', Response.json({ status: 'queued' }), 'MEDIA_RESPONSE_INVALID'],
  ])('rejects %s', async (_label, response, code) => {
    await expect(fetchGatewayVideo(input(), vi.fn<typeof fetch>(async () => response))).rejects.toMatchObject({ code })
  })

  it('rejects malformed JSON text and a missing response body', async () => {
    await expect(fetchGatewayVideo(input(), vi.fn<typeof fetch>(async () => new Response('no'))))
      .rejects.toMatchObject({ code: 'MEDIA_RESPONSE_INVALID' })
    await expect(fetchGatewayVideo(input(), vi.fn<typeof fetch>(async () => new Response(null))))
      .rejects.toMatchObject({ code: 'MEDIA_RESPONSE_INVALID' })
  })

  it('maps failed JSON response streams to a stable response failure', async () => {
    await expect(fetchGatewayVideo(input(), vi.fn<typeof fetch>(async () => new Response(new ReadableStream({
      pull(controller) {
        controller.error(new Error('stream failed'))
      },
    }))))).rejects.toMatchObject({ code: 'MEDIA_RESPONSE_INVALID' })
  })

  it('enforces declared and streamed JSON byte ceilings', async () => {
    await expect(fetchGatewayVideo(
      input(),
      vi.fn<typeof fetch>(async () => Response.json({ id: 'task', status: 'queued' }, {
        headers: { 'content-length': '100' },
      })),
      { maxJsonBytes: 10 },
    )).rejects.toMatchObject({ code: 'MEDIA_RESPONSE_INVALID' })
    await expect(fetchGatewayVideo(
      input(),
      vi.fn<typeof fetch>(async () => new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2, 3]))
          controller.close()
        },
      }))),
      { maxJsonBytes: 2 },
    )).rejects.toMatchObject({ code: 'MEDIA_RESPONSE_INVALID' })
  })

  it('maps content transport failures and unsupported video bytes', async () => {
    const transport = vi.fn<typeof fetch>(async (url) => {
      const target = requestUrl(url)
      if (target.endsWith('/videos')) return Response.json({ id: 'task', status: 'completed' })
      throw new TypeError('offline')
    })
    await expect(fetchGatewayVideo(input(), transport)).rejects.toMatchObject({ code: 'MEDIA_UNAVAILABLE' })

    const unsupported = vi.fn<typeof fetch>(async url => requestUrl(url).endsWith('/videos')
      ? Response.json({ id: 'task', status: 'completed' })
      : new Response('plain text'))
    await expect(fetchGatewayVideo(input(), unsupported)).rejects.toMatchObject({ code: 'MEDIA_RESPONSE_INVALID' })
  })

  it('maps a failed content stream to a media failure', async () => {
    const fetchMock = vi.fn<typeof fetch>(async url => requestUrl(url).endsWith('/videos')
      ? Response.json({ id: 'task', status: 'completed' })
      : new Response(new ReadableStream({
        pull(controller) {
          controller.error(new Error('download failed'))
        },
      })))
    await expect(fetchGatewayVideo(input(), fetchMock)).rejects.toMatchObject({ code: 'MEDIA_UNAVAILABLE' })
  })

  it('enforces the generated-video byte ceiling', async () => {
    const fetchMock = vi.fn<typeof fetch>(async url => requestUrl(url).endsWith('/videos')
      ? Response.json({ id: 'task', status: 'completed' })
      : new Response(MP4))
    await expect(fetchGatewayVideo(input(), fetchMock, { maxVideoBytes: 4 }))
      .rejects.toMatchObject({ code: 'MEDIA_RESPONSE_INVALID' })
  })

  it('reports a polling deadline as a stable timeout', async () => {
    vi.useFakeTimers()
    try {
      const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ id: 'task', status: 'queued' }))
      const pending = fetchGatewayVideo(input({ timeoutMs: 5, pollIntervalMs: 5 }), fetchMock)
      const observed = expect(pending).rejects.toMatchObject({ code: 'MEDIA_TIMEOUT' })
      await vi.advanceTimersByTimeAsync(6)
      await observed
    } finally {
      vi.useRealTimers()
    }
  })

  it('preserves caller cancellation before and during polling', async () => {
    const before = new AbortController()
    before.abort(new DOMException('cancelled', 'AbortError'))
    await expect(fetchGatewayVideo(input({ signal: before.signal }), vi.fn<typeof fetch>(async (_url, init) => {
      init?.signal?.throwIfAborted()
      return Response.json({ id: 'task', status: 'queued' })
    }))).rejects.toMatchObject({ name: 'AbortError' })

    const during = new AbortController()
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ id: 'task', status: 'queued' }))
    const pending = fetchGatewayVideo(input({ signal: during.signal, pollIntervalMs: 1000 }), fetchMock)
    during.abort(new DOMException('cancelled', 'AbortError'))
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('preserves a caller cancellation reason on a failed first request', async () => {
    const controller = new AbortController()
    const reason = new Error('cancelled by caller')
    controller.abort(reason)
    const fetchMock = vi.fn<typeof fetch>(async () => { throw new TypeError('aborted request') })
    await expect(fetchGatewayVideo(input({ signal: controller.signal }), fetchMock)).rejects.toBe(reason)
  })
})
