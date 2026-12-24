// @vitest-environment node
import { Buffer } from 'node:buffer'
import { afterEach, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Agent, ModelSelection } from '@deepseek-ai/dsh-agent'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import type { EnterpriseAccessGrant } from '@deepseek-ai/dsh-enterprise-account'
import LlmRuntime, {
  LlmAdapter, ReasoningEffortId, type GenerateOptions, type StreamChunk,
} from '@deepseek-ai/dsh-llm'
import EnterpriseModelGateway from '../src/index.ts'

const MODEL_GATEWAY_CREDENTIAL_REF = credentialRef('ENTERPRISE_MODEL_GATEWAY_API_KEY')
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWNgZGIGAAAOAAeCcsnOAAAAAElFTkSuQmCC'

const cleanups: Array<() => Promise<unknown>> = []

afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function grant(accessToken = 'access-token'): EnterpriseAccessGrant {
  return {
    accessToken,
    accessTokenExpiresAt: Date.now() + 60_000,
    userId: 'user-10001' as EnterpriseAccessGrant['userId'],
    tenantId: 'tenant-a' as EnterpriseAccessGrant['tenantId'],
  }
}

function boot(gateway: EnterpriseAccessGrant | null = grant(), provideLlm = true) {
  const ctx = new Context()
  cleanups.push(() => ctx.fiber.dispose())
  let storedKey: string | undefined
  const credentials = {
    set: vi.fn(async (_ref: unknown, value: string) => { storedKey = value }),
    unset: vi.fn(async (_ref: unknown) => { storedKey = undefined }),
    resolve: vi.fn(async () => storedKey === undefined ? undefined : { value: storedKey, source: 'fixture' }),
  }
  const settings = {
    update: vi.fn(async (_ns: string, _patch: object) => {}),
    mutate: vi.fn(async (_ns: string, _ops: readonly object[]) => {}),
  }
  const account = {
    resolveAccessTokenForOrigin: vi.fn(async () => gateway ?? undefined),
    renewAccessTokenForOrigin: vi.fn(async () => gateway ?? undefined),
    signOut: vi.fn(async () => ({ status: 'signed-out', attempt: null })),
    setAccountNotice: vi.fn(),
  }
  const providers = new Set<string>()
  const liveAgents: Agent[] = []
  const llm = {
    listProviders: vi.fn(() => [...providers].map(id => ({ id, name: id }))),
  }
  ctx.provide('credentials', credentials as never)
  ctx.provide('settings', settings as never)
  ctx.provide('agents', { list: () => liveAgents } as never)
  if (provideLlm) ctx.provide('llm', llm as never)
  ctx.provide('enterpriseAccount', account as never)
  return { ctx, credentials, settings, account, llm, providers, liveAgents }
}

function modelAgent(initial: ModelSelection): {
  agent: Agent
  writes: ModelSelection[]
} {
  let current = { ...initial }
  const writes: ModelSelection[] = []
  return {
    agent: {
      model: {
        current: () => ({ ...current }),
        select: (selection: ModelSelection) => {
          current = { ...selection }
          writes.push({ ...selection })
        },
      },
    } as never,
    writes,
  }
}

class SequenceAdapter extends LlmAdapter {
  calls = 0

  constructor(private readonly scripts: readonly (readonly StreamChunk[])[]) {
    super()
  }

  async * stream(_options: GenerateOptions): AsyncIterable<StreamChunk> {
    const script = this.scripts[Math.min(this.calls, this.scripts.length - 1)] ?? []
    this.calls++
    yield * script
  }
}

const AUTH_FINISH: StreamChunk = {
  type: 'finish',
  reason: { kind: 'error', failure: { code: 'AUTH', message: 'credential rejected' } },
}

const CHAT_MODEL = {
  id: 'gateway-model',
  name: 'Gateway Model',
  selectableInChat: true,
  capabilities: {
    chat: true,
    toolCalling: true,
    reasoning: true,
    imageGeneration: false,
    videoGeneration: false,
  },
  inputModalities: ['text', 'image'],
  outputModalities: ['text'],
  contextWindow: 131_072,
  maxOutputTokens: 32_768,
  reasoning: {
    defaultEffort: 'medium',
    efforts: { off: null, low: 'low', medium: 'medium', high: 'high' },
  },
} as const

const IMAGE_MODEL = {
  id: 'image-model',
  name: 'Image Model',
  selectableInChat: false,
  capabilities: {
    chat: false,
    toolCalling: false,
    reasoning: false,
    imageGeneration: true,
    videoGeneration: false,
  },
  inputModalities: ['text', 'image'],
  outputModalities: ['image'],
} as const

const VIDEO_MODEL = {
  id: 'video-model',
  name: 'Video Model',
  selectableInChat: false,
  capabilities: {
    chat: false,
    toolCalling: false,
    reasoning: false,
    imageGeneration: false,
    videoGeneration: true,
  },
  inputModalities: ['text', 'image'],
  outputModalities: ['video'],
} as const

const CHAT_NO_REASONING = {
  id: 'gateway-non-reasoning',
  selectableInChat: true,
  capabilities: {
    chat: true,
    toolCalling: true,
    reasoning: false,
    imageGeneration: false,
    videoGeneration: false,
  },
  inputModalities: ['text'],
  outputModalities: ['text'],
  contextWindow: 8_192,
  maxOutputTokens: 2_048,
} as const

function catalogResponse(
  models: readonly object[] = [CHAT_MODEL, IMAGE_MODEL],
  catalogVersion = 'catalog-v1',
): Response {
  return Response.json({
    code: '00000',
    message: 'success',
    data: { modelCatalog: { catalogVersion, models } },
  })
}

function bootstrapResponse(
  baseUrl = 'https://gateway.example.com/v1',
  apiKey = 'sk-model',
  configVersion = 'v1',
): Response {
  return Response.json({
    code: '00000',
    message: 'success',
    data: {
      sub: 'user-10001',
      tenantId: 'tenant-a',
      modelGateway: {
        baseUrl,
        apiKey,
        expiresAt: '2099-01-01T00:00:00Z',
        configVersion,
      },
    },
  })
}

function successFetch(
  baseUrl = 'https://gateway.example.com/v1',
  models: readonly object[] = [CHAT_MODEL, IMAGE_MODEL],
): void {
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url.endsWith('/api/v1/desktop/bootstrap')) {
      return Response.json({
        code: '00000',
        message: 'success',
        data: {
          sub: 'user-10001',
          tenantId: 'tenant-a',
          modelGateway: {
            baseUrl,
            apiKey: 'sk-model',
            expiresAt: '2099-01-01T00:00:00Z',
            configVersion: '2026-11-20.1',
          },
        },
      })
    }
    if (url === 'https://auth.example.com/api/v1/desktop/model-catalog') {
      return catalogResponse(models)
    }
    if (url === `${baseUrl}/images/generations`) return Response.json({ data: [{ b64_json: PNG }] })
    if (url === `${baseUrl}/images/edits`) return Response.json({ data: [{ b64_json: PNG }] })
    return new Response('missing', { status: 404 })
  }))
}

function requestBody(init: RequestInit | undefined): unknown {
  if (typeof init?.body !== 'string') throw new Error('expected a JSON string request body')
  return JSON.parse(init.body)
}

it('stores the account key and writes one OpenAI-compatible pi-ai route', async () => {
  successFetch()
  const { ctx, credentials, settings, account } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledOnce() })

  expect(account.resolveAccessTokenForOrigin).toHaveBeenCalledWith('https://auth.example.com')
  expect(credentials.set).toHaveBeenCalledWith(MODEL_GATEWAY_CREDENTIAL_REF, 'sk-model')
  expect(settings.update).toHaveBeenCalledWith('llm-pi-ai', {
    providers: {
      'enterprise-model-gateway': {
        displayName: 'Enterprise Model Gateway',
        apiKeyEnv: MODEL_GATEWAY_CREDENTIAL_REF,
        api: 'openai-completions',
        baseURL: 'https://gateway.example.com/v1',
        compat: { supportsDeveloperRole: false },
        reasoning: 'medium',
        models: [{
          id: 'gateway-model',
          name: 'Gateway Model',
          contextWindow: 131_072,
          maxTokens: 32_768,
          input: ['text', 'image'],
          reasoningEfforts: { off: null, low: 'low', medium: 'medium', high: 'high' },
        }],
      },
    },
  })
  expect(vi.mocked(fetch).mock.calls.map(([input]) =>
    input instanceof Request ? input.url : input.toString())).toEqual([
    'https://auth.example.com/api/v1/desktop/bootstrap',
    'https://auth.example.com/api/v1/desktop/model-catalog',
  ])
  expect(ctx.enterpriseModelGateway.getCatalog()).toEqual({
    catalogVersion: 'catalog-v1',
    models: [CHAT_MODEL, IMAGE_MODEL],
  })

  settings.update.mockClear()
  ctx.emit('enterprise-account/credentials-changed')
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledOnce() })
})

it('generates images with the first catalog image model and the live gateway key', async () => {
  successFetch()
  const { ctx, credentials } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(credentials.set).toHaveBeenCalledOnce() })
  const result = await ctx.enterpriseModelGateway.generateImage({ prompt: 'A red square' })
  expect(result).toMatchObject({
    model: 'image-model',
    images: [{ mediaType: 'image/png', data: Uint8Array.from(Buffer.from(PNG, 'base64')) }],
  })
})

it('edits images with the selected catalog model and source bytes', async () => {
  successFetch()
  const { ctx, credentials } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(credentials.set).toHaveBeenCalledOnce() })
  const result = await ctx.enterpriseModelGateway.editImage({
    prompt: 'Make the square blue',
    size: '1024x1024',
    images: [{ data: Buffer.from(PNG, 'base64'), mediaType: 'image/png' }],
  })
  expect(result).toMatchObject({
    model: 'image-model',
    images: [{ mediaType: 'image/png', data: Uint8Array.from(Buffer.from(PNG, 'base64')) }],
  })
})

it('generates videos by submitting, polling, and downloading the completed artifact', async () => {
  const mp4 = Buffer.from('000000186674797069736f6d', 'hex')
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url.endsWith('/api/v1/desktop/bootstrap')) return bootstrapResponse()
    if (url.endsWith('/api/v1/desktop/model-catalog')) return catalogResponse([CHAT_MODEL, VIDEO_MODEL])
    if (url === 'https://gateway.example.com/v1/videos') {
      expect(requestBody(init)).toEqual({
        model: 'video-model',
        prompt: 'A red ball rolls across a table',
        size: '1280*720',
        seconds: 2,
      })
      return Response.json({ id: 'video-task', status: 'queued' })
    }
    if (url === 'https://gateway.example.com/v1/videos/video-task') {
      return Response.json({ id: 'video-task', status: 'completed', progress: 100 })
    }
    if (url === 'https://gateway.example.com/v1/videos/video-task/content') {
      return new Response(mp4, { headers: { 'content-type': 'video/mp4' } })
    }
    return new Response('missing', { status: 404 })
  }))
  const { ctx, credentials } = boot()
  await ctx.plugin(EnterpriseModelGateway, {
    apiBaseUrl: 'https://auth.example.com',
    videoPollIntervalMs: 100,
  }).await()
  await vi.waitFor(() => { expect(credentials.set).toHaveBeenCalledOnce() })
  await expect(ctx.enterpriseModelGateway.generateVideo({
    prompt: 'A red ball rolls across a table',
    size: '1280*720',
    seconds: 2,
    signal: new AbortController().signal,
  })).resolves.toMatchObject({
    model: 'video-model',
    video: { taskId: 'video-task', mediaType: 'video/mp4', data: Uint8Array.from(mp4) },
  })
})

it('reports a requested model that does not support video generation', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url.endsWith('/api/v1/desktop/bootstrap')) return bootstrapResponse()
    if (url.endsWith('/api/v1/desktop/model-catalog')) return catalogResponse([CHAT_MODEL, VIDEO_MODEL])
    return new Response('missing', { status: 404 })
  }))
  const { ctx, credentials } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(credentials.set).toHaveBeenCalledOnce() })
  await expect(ctx.enterpriseModelGateway.generateVideo({ prompt: 'A red ball', model: 'image-model' }))
    .rejects.toMatchObject({ name: 'EnterpriseGatewayError', code: 'MEDIA_MODEL_UNAVAILABLE' })
})

it('uses catalog defaults when video controls and caller signal are absent', async () => {
  const mp4 = Buffer.from('000000186674797069736f6d', 'hex')
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url.endsWith('/api/v1/desktop/bootstrap')) return bootstrapResponse()
    if (url.endsWith('/api/v1/desktop/model-catalog')) return catalogResponse([CHAT_MODEL, VIDEO_MODEL])
    if (url === 'https://gateway.example.com/v1/videos') {
      expect(requestBody(init)).toEqual({
        model: 'video-model',
        prompt: 'A quiet lake',
      })
      return Response.json({ id: 'default-video', status: 'completed' })
    }
    if (url === 'https://gateway.example.com/v1/videos/default-video/content') return new Response(mp4)
    return new Response('missing', { status: 404 })
  }))
  const { ctx, credentials } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(credentials.set).toHaveBeenCalledOnce() })
  await expect(ctx.enterpriseModelGateway.generateVideo({ prompt: 'A quiet lake' }))
    .resolves.toMatchObject({ model: 'video-model', video: { taskId: 'default-video' } })
})

it('refreshes a rejected image key once and retries the generation', async () => {
  successFetch()
  const { ctx, credentials } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(credentials.set).toHaveBeenCalledOnce() })
  const fetchMock = vi.mocked(fetch)
  let imageCalls = 0
  fetchMock.mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url === 'https://gateway.example.com/v1/images/generations') {
      imageCalls++
      if (imageCalls === 1) return new Response(null, { status: 401 })
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer sk-refreshed')
      return Response.json({ data: [{ b64_json: PNG }] })
    }
    if (url.endsWith('/api/v1/desktop/bootstrap')) return bootstrapResponse(undefined, 'sk-refreshed')
    if (url.endsWith('/api/v1/desktop/model-catalog')) return catalogResponse()
    return new Response('missing', { status: 404 })
  })
  await expect(ctx.enterpriseModelGateway.generateImage({ prompt: 'A red square' })).resolves.toMatchObject({
    model: 'image-model',
  })
  expect(imageCalls).toBe(2)
  expect(credentials.set).toHaveBeenLastCalledWith(MODEL_GATEWAY_CREDENTIAL_REF, 'sk-refreshed')
})

it('reports a requested model that does not support image generation', async () => {
  successFetch()
  const { ctx, credentials } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(credentials.set).toHaveBeenCalledOnce() })
  await expect(ctx.enterpriseModelGateway.generateImage({ prompt: 'A red square', model: 'gateway-model' }))
    .rejects.toMatchObject({ name: 'EnterpriseGatewayError', code: 'MEDIA_MODEL_UNAVAILABLE' })
})

it('refreshes a cleared catalog before image generation and forwards an optional size', async () => {
  successFetch()
  const { ctx, credentials } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(credentials.set).toHaveBeenCalledOnce() })
  await ctx.enterpriseModelGateway.clear()
  const fetchMock = vi.mocked(fetch)
  fetchMock.mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url.endsWith('/api/v1/desktop/bootstrap')) return bootstrapResponse()
    if (url.endsWith('/api/v1/desktop/model-catalog')) return catalogResponse()
    if (url === 'https://gateway.example.com/v1/images/generations') {
      expect(requestBody(init)).toMatchObject({ size: '1024x1024' })
      return Response.json({ data: [{ b64_json: PNG }] })
    }
    return new Response('missing', { status: 404 })
  })
  await expect(ctx.enterpriseModelGateway.generateImage({
    prompt: 'A red square', size: '1024x1024', signal: new AbortController().signal,
  }))
    .resolves.toMatchObject({ model: 'image-model' })
})

it('refreshes once when image generation finds no stored key', async () => {
  successFetch()
  const { ctx, credentials } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(credentials.set).toHaveBeenCalledOnce() })
  credentials.resolve.mockResolvedValueOnce(undefined)
  await expect(ctx.enterpriseModelGateway.generateImage({ prompt: 'A red square' }))
    .resolves.toMatchObject({ model: 'image-model' })
  expect(credentials.set).toHaveBeenCalledTimes(2)
})

it('fails safely when no gateway key exists after refresh', async () => {
  successFetch()
  const { ctx, credentials } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(credentials.set).toHaveBeenCalledOnce() })
  credentials.resolve.mockResolvedValue(undefined)
  await expect(ctx.enterpriseModelGateway.generateImage({ prompt: 'A red square' }))
    .rejects.toMatchObject({ code: 'GATEWAY_AUTH' })
})

it('fails when a refreshed key cannot be resolved after image authentication rejection', async () => {
  successFetch()
  const { ctx, credentials } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(credentials.set).toHaveBeenCalledOnce() })
  credentials.resolve.mockResolvedValueOnce({ value: 'sk-model', source: 'fixture' }).mockResolvedValueOnce(undefined)
  vi.mocked(fetch).mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url === 'https://gateway.example.com/v1/images/generations') return new Response(null, { status: 401 })
    if (url.endsWith('/api/v1/desktop/bootstrap')) return bootstrapResponse()
    if (url.endsWith('/api/v1/desktop/model-catalog')) return catalogResponse()
    return new Response('missing', { status: 404 })
  })
  await expect(ctx.enterpriseModelGateway.generateImage({ prompt: 'A red square' }))
    .rejects.toMatchObject({ code: 'GATEWAY_AUTH' })
})

it('does not refresh the key for a non-authentication image failure', async () => {
  successFetch()
  const { ctx, credentials, account } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(credentials.set).toHaveBeenCalledOnce() })
  const resolves = account.resolveAccessTokenForOrigin.mock.calls.length
  vi.mocked(fetch).mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url === 'https://gateway.example.com/v1/images/generations') return new Response(null, { status: 503 })
    return new Response('missing', { status: 404 })
  })
  await expect(ctx.enterpriseModelGateway.generateImage({ prompt: 'A red square' }))
    .rejects.toMatchObject({ code: 'MEDIA_UNAVAILABLE' })
  expect(account.resolveAccessTokenForOrigin).toHaveBeenCalledTimes(resolves)
})

it('reports a catalog with no image-capable model', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url.endsWith('/api/v1/desktop/bootstrap')) return bootstrapResponse()
    if (url.endsWith('/api/v1/desktop/model-catalog')) return catalogResponse([CHAT_MODEL])
    return new Response('missing', { status: 404 })
  }))
  const { ctx, credentials } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(credentials.set).toHaveBeenCalledOnce() })
  await expect(ctx.enterpriseModelGateway.generateImage({ prompt: 'A red square' }))
    .rejects.toMatchObject({ code: 'MEDIA_MODEL_UNAVAILABLE' })
})

it('reports an unavailable catalog when a forced refresh leaves no catalog', async () => {
  successFetch()
  const { ctx, credentials } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(credentials.set).toHaveBeenCalledOnce() })
  const gateway = ctx.enterpriseModelGateway
  await gateway.clear()
  vi.spyOn(gateway, 'refresh').mockResolvedValue(undefined)
  await expect(gateway.generateImage({ prompt: 'A red square' }))
    .rejects.toMatchObject({ code: 'MEDIA_MODEL_UNAVAILABLE' })
})

it('retains an image-only platform catalog without publishing an empty chat route', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url.endsWith('/api/v1/desktop/bootstrap')) {
      return Response.json({
        code: '00000',
        message: 'success',
        data: {
          sub: 'user-10001',
          tenantId: 'tenant-a',
          modelGateway: {
            baseUrl: 'https://gateway.example.com/v1',
            apiKey: 'sk-model',
            expiresAt: '2099-01-01T00:00:00Z',
            configVersion: 'v1',
          },
        },
      })
    }
    if (url.endsWith('/api/v1/desktop/model-catalog')) return catalogResponse([IMAGE_MODEL])
    return new Response('missing', { status: 404 })
  }))
  const { ctx, credentials, settings } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()

  await vi.waitFor(() => { expect(settings.mutate).toHaveBeenCalledOnce() })
  expect(settings.update).not.toHaveBeenCalled()
  expect(credentials.set).toHaveBeenCalledWith(MODEL_GATEWAY_CREDENTIAL_REF, 'sk-model')
  expect(settings.mutate).toHaveBeenCalledWith('llm-pi-ai', [
    { op: 'unset', path: ['providers', 'enterprise-model-gateway'] },
  ])
  expect(ctx.enterpriseModelGateway.getCatalog()).toEqual({
    catalogVersion: 'catalog-v1',
    models: [IMAGE_MODEL],
  })
})

it('projects mixed reasoning models without inventing a provider default', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url.endsWith('/api/v1/desktop/bootstrap')) {
      return Response.json({
        code: '00000',
        message: 'success',
        data: {
          sub: 'user-10001',
          tenantId: 'tenant-a',
          modelGateway: {
            baseUrl: 'https://gateway.example.com/v1',
            apiKey: 'sk-model',
            expiresAt: '2099-01-01T00:00:00Z',
            configVersion: 'v1',
          },
        },
      })
    }
    if (url.endsWith('/api/v1/desktop/model-catalog')) {
      return catalogResponse([CHAT_MODEL, CHAT_NO_REASONING])
    }
    return new Response('missing', { status: 404 })
  }))
  const { ctx, settings } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledOnce() })

  expect(settings.update).toHaveBeenCalledWith('llm-pi-ai', {
    providers: {
      'enterprise-model-gateway': {
        displayName: 'Enterprise Model Gateway',
        apiKeyEnv: MODEL_GATEWAY_CREDENTIAL_REF,
        api: 'openai-completions',
        baseURL: 'https://gateway.example.com/v1',
        compat: { supportsDeveloperRole: false },
        models: [
          expect.objectContaining({ id: 'gateway-model', name: 'Gateway Model' }),
          {
            id: 'gateway-non-reasoning',
            contextWindow: 8_192,
            maxTokens: 2_048,
            input: ['text'],
            reasoningEfforts: false,
          },
        ],
      },
    },
  })
})

it('retains the last catalog and applies a new key when the catalog is temporarily unavailable', async () => {
  let bootstrapCalls = 0
  let catalogCalls = 0
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url.endsWith('/api/v1/desktop/bootstrap')) {
      bootstrapCalls++
      return Response.json({
        code: '00000',
        message: 'success',
        data: {
          sub: 'user-10001',
          tenantId: 'tenant-a',
          modelGateway: {
            baseUrl: 'https://gateway.example.com/v1',
            apiKey: `sk-${String(bootstrapCalls)}`,
            expiresAt: '2099-01-01T00:00:00Z',
            configVersion: `credential-${String(bootstrapCalls)}`,
          },
        },
      })
    }
    if (url.endsWith('/api/v1/desktop/model-catalog')) {
      catalogCalls++
      return catalogCalls === 1
        ? catalogResponse()
        : new Response('upstream unavailable', { status: 503 })
    }
    return new Response('missing', { status: 404 })
  }))
  const { ctx, credentials, settings } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledOnce() })
  credentials.set.mockClear()
  settings.update.mockClear()

  await expect(ctx.enterpriseModelGateway.refresh()).resolves.toBeUndefined()

  expect(credentials.set).toHaveBeenCalledWith(MODEL_GATEWAY_CREDENTIAL_REF, 'sk-2')
  expect(settings.update).toHaveBeenCalledWith('llm-pi-ai', {
    providers: {
      'enterprise-model-gateway': {
        displayName: 'Enterprise Model Gateway',
        apiKeyEnv: MODEL_GATEWAY_CREDENTIAL_REF,
        api: 'openai-completions',
        baseURL: 'https://gateway.example.com/v1',
        compat: { supportsDeveloperRole: false },
        reasoning: 'medium',
        models: [{
          id: 'gateway-model',
          name: 'Gateway Model',
          contextWindow: 131_072,
          maxTokens: 32_768,
          input: ['text', 'image'],
          reasoningEfforts: { off: null, low: 'low', medium: 'medium', high: 'high' },
        }],
      },
    },
  })
  expect(ctx.enterpriseModelGateway.getCatalog()?.catalogVersion).toBe('catalog-v1')
})

it('refreshes the platform catalog at its configured interval', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-20T08:00:00Z'))
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url.endsWith('/api/v1/desktop/bootstrap')) {
      return Response.json({
        code: '00000',
        message: 'success',
        data: {
          sub: 'user-10001',
          tenantId: 'tenant-a',
          modelGateway: {
            baseUrl: 'https://gateway.example.com/v1',
            apiKey: 'sk-model',
            expiresAt: '2099-01-01T00:00:00Z',
            configVersion: 'v1',
          },
        },
      })
    }
    if (url.endsWith('/api/v1/desktop/model-catalog')) return catalogResponse()
    return new Response('missing', { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  const { ctx, settings } = boot()
  await ctx.plugin(EnterpriseModelGateway, {
    apiBaseUrl: 'https://auth.example.com',
    catalogRefreshIntervalMs: 60_000,
  }).await()
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledOnce() })
  fetchMock.mockClear()
  settings.update.mockClear()

  await vi.advanceTimersByTimeAsync(60_000)
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledOnce() })

  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('logs credential and catalog version advances', async () => {
  let refresh = 0
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url.endsWith('/api/v1/desktop/bootstrap')) {
      refresh++
      return Response.json({
        code: '00000',
        message: 'success',
        data: {
          sub: 'user-10001',
          tenantId: 'tenant-a',
          modelGateway: {
            baseUrl: 'https://gateway.example.com/v1',
            apiKey: 'sk-model',
            expiresAt: '2099-01-01T00:00:00Z',
            configVersion: `credentials-${String(refresh)}`,
          },
        },
      })
    }
    if (url.endsWith('/api/v1/desktop/model-catalog')) {
      return catalogResponse([CHAT_MODEL], `catalog-${String(refresh)}`)
    }
    return new Response('missing', { status: 404 })
  }))
  const { ctx, settings } = boot()
  const info = vi.spyOn(ctx.logger, 'info').mockImplementation(() => {})
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledOnce() })

  await ctx.enterpriseModelGateway.refresh()

  expect(info).toHaveBeenCalledWith(expect.stringContaining('credential configuration advanced from credentials-1 to credentials-2'))
  expect(info).toHaveBeenCalledWith(expect.stringContaining('model catalog advanced from catalog-1 to catalog-2'))
})

it('defaults the gateway refresh lead to one hour', () => {
  expect(EnterpriseModelGateway.Config({ apiBaseUrl: 'https://auth.example.com' })).toMatchObject({
    refreshLeadMs: 3_600_000,
    catalogRefreshIntervalMs: 3_600_000,
  })
})

it('ignores a legacy renewable field and keeps scheduling from expiresAt', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-20T08:00:00Z'))
  const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1_000).toISOString()
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url.endsWith('/api/v1/desktop/bootstrap')) {
      return Response.json({
        code: '00000',
        message: 'success',
        data: {
          sub: 'user-10001',
          tenantId: 'tenant-a',
          modelGateway: {
            baseUrl: 'https://gateway.example.com/v1',
            apiKey: 'sk-model',
            expiresAt,
            renewable: false,
            configVersion: 'v1',
          },
        },
      })
    }
    if (url === 'https://auth.example.com/api/v1/desktop/model-catalog') return catalogResponse()
    return new Response('missing', { status: 404 })
  }))
  const { ctx, account } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()

  await ctx.enterpriseModelGateway.refresh()

  expect(vi.getTimerCount()).toBe(1)
  expect(account.setAccountNotice).not.toHaveBeenCalledWith(expect.objectContaining({
    kind: 'model-gateway-refresh-paused',
  }))
})

it('stops key renewal but keeps catalog refresh when bootstrap does not advance expiresAt', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-20T08:00:00Z'))
  const expiresAt = new Date(Date.now() + 30 * 60 * 1_000).toISOString()
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url.endsWith('/api/v1/desktop/bootstrap')) {
      return Response.json({
        code: '00000',
        message: 'success',
        data: {
          sub: 'user-10001',
          tenantId: 'tenant-a',
          modelGateway: {
            baseUrl: 'https://gateway.example.com/v1',
            apiKey: 'sk-model',
            expiresAt,
            configVersion: 'v1',
          },
        },
      })
    }
    if (url === 'https://auth.example.com/api/v1/desktop/model-catalog') return catalogResponse()
    return new Response('missing', { status: 404 })
  }))
  const { ctx, account } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await ctx.enterpriseModelGateway.refresh()
  expect(vi.getTimerCount()).toBe(1)

  await ctx.enterpriseModelGateway.refresh()

  expect(vi.getTimerCount()).toBe(1)
  expect(account.setAccountNotice).toHaveBeenCalledWith({
    kind: 'model-gateway-refresh-paused',
  })
})

it('keeps automatic refresh when unchanged expiresAt is outside the renewal window', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-20T08:00:00Z'))
  const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1_000).toISOString()
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url.endsWith('/api/v1/desktop/bootstrap')) {
      return Response.json({
        code: '00000',
        message: 'success',
        data: {
          sub: 'user-10001',
          tenantId: 'tenant-a',
          modelGateway: {
            baseUrl: 'https://gateway.example.com/v1',
            apiKey: 'sk-model',
            expiresAt,
            configVersion: 'v1',
          },
        },
      })
    }
    if (url === 'https://auth.example.com/api/v1/desktop/model-catalog') return catalogResponse()
    return new Response('missing', { status: 404 })
  }))
  const { ctx, account } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await ctx.enterpriseModelGateway.refresh()
  await ctx.enterpriseModelGateway.refresh()

  expect(vi.getTimerCount()).toBe(1)
  expect(account.setAccountNotice).not.toHaveBeenCalledWith(expect.objectContaining({
    kind: 'model-gateway-refresh-paused',
  }))
})

it('retries an upstream renewal failure once and then stops scheduling', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-20T08:00:00Z'))
  const fetchMock = vi.fn(async () => Response.json({ code: 'B0466' }, { status: 502 }))
  vi.stubGlobal('fetch', fetchMock)
  const { ctx } = boot()
  await ctx.plugin(EnterpriseModelGateway, {
    apiBaseUrl: 'https://auth.example.com',
    retryDelayMs: 2_000,
  }).await()

  await expect(ctx.enterpriseModelGateway.refresh()).rejects.toMatchObject({ code: 'UPSTREAM' })
  expect(fetchMock).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(1)
  const request = { provider: 'enterprise-model-gateway' }
  await ctx.waterfall('agent/request', request as never, () => Promise.resolve(request as never))
  expect(fetchMock).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(2_000)
  await Promise.resolve()

  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(0)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('renews a rejected access token and retries bootstrap once', async () => {
  let revoked = false
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url === 'https://auth.example.com/api/v1/desktop/bootstrap') {
      const authorization = new Headers(init?.headers).get('authorization')
      if (revoked && authorization === 'Bearer old-access') {
        return Response.json({ code: 'AUTH' }, { status: 401 })
      }
      return Response.json({
        code: '00000',
        message: 'success',
        data: {
          sub: 'user-10001',
          tenantId: 'tenant-a',
          modelGateway: {
            baseUrl: 'https://gateway.example.com/v1',
            apiKey: 'sk-model',
            expiresAt: '2099-01-01T00:00:00Z',
            configVersion: 'v1',
          },
        },
      })
    }
    if (url === 'https://auth.example.com/api/v1/desktop/model-catalog') return catalogResponse()
    return new Response('missing', { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  const { ctx, settings, account } = boot(grant('old-access'))
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledOnce() })
  account.renewAccessTokenForOrigin.mockResolvedValue(grant('new-access'))
  revoked = true
  fetchMock.mockClear()
  settings.update.mockClear()

  await ctx.enterpriseModelGateway.refresh()

  expect(account.renewAccessTokenForOrigin).toHaveBeenCalledWith('https://auth.example.com')
  expect(fetchMock.mock.calls.map(([input]) => input instanceof Request ? input.url : input.toString())).toEqual([
    'https://auth.example.com/api/v1/desktop/bootstrap',
    'https://auth.example.com/api/v1/desktop/bootstrap',
    'https://auth.example.com/api/v1/desktop/model-catalog',
  ])
  expect(new Headers(fetchMock.mock.calls[1]![1]!.headers).get('authorization')).toBe('Bearer new-access')
  expect(settings.update).toHaveBeenCalledOnce()
})

it('renews a rejected access token and retries the platform catalog once', async () => {
  let revoked = false
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url === 'https://auth.example.com/api/v1/desktop/bootstrap') {
      return Response.json({
        code: '00000',
        message: 'success',
        data: {
          sub: 'user-10001',
          tenantId: 'tenant-a',
          modelGateway: {
            baseUrl: 'https://gateway.example.com/v1',
            apiKey: 'sk-model',
            expiresAt: '2099-01-01T00:00:00Z',
            configVersion: 'v1',
          },
        },
      })
    }
    if (url === 'https://auth.example.com/api/v1/desktop/model-catalog') {
      const authorization = new Headers(init?.headers).get('authorization')
      return revoked && authorization === 'Bearer old-access'
        ? Response.json({ code: 'AUTH' }, { status: 401 })
        : catalogResponse()
    }
    return new Response('missing', { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  const { ctx, settings, account } = boot(grant('old-access'))
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledOnce() })
  account.renewAccessTokenForOrigin.mockResolvedValue(grant('new-access'))
  revoked = true
  settings.update.mockClear()
  fetchMock.mockClear()

  await ctx.enterpriseModelGateway.refresh()

  expect(fetchMock.mock.calls.map(([input]) => input instanceof Request ? input.url : input.toString())).toEqual([
    'https://auth.example.com/api/v1/desktop/bootstrap',
    'https://auth.example.com/api/v1/desktop/model-catalog',
    'https://auth.example.com/api/v1/desktop/model-catalog',
  ])
  expect(new Headers(fetchMock.mock.calls[2]![1]!.headers).get('authorization')).toBe('Bearer new-access')
  expect(account.renewAccessTokenForOrigin).toHaveBeenCalledWith('https://auth.example.com')
  expect(settings.update).toHaveBeenCalledOnce()
})

it('refreshes the key and requests one failed-step retry for AUTH before output', async () => {
  successFetch()
  const { ctx, credentials, settings, account } = boot(undefined, false)
  await ctx.plugin(LlmRuntime)
  const adapter = new SequenceAdapter([
    [AUTH_FINISH],
    [{ type: 'finish', reason: { kind: 'stop' } }],
  ])
  ctx.llm.registerAdapter(['enterprise-model-gateway'], adapter)
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledOnce() })
  credentials.set.mockClear()
  const fetchMock = vi.mocked(fetch)
  fetchMock.mockClear()
  const signal = new AbortController().signal

  const first: StreamChunk[] = []
  for await (const chunk of ctx.llm.stream({
    provider: 'enterprise-model-gateway',
    model: 'gateway-model',
    messages: [],
    signal,
  })) first.push(chunk)

  expect(first).toEqual([AUTH_FINISH])
  expect(adapter.calls).toBe(1)
  const agent = {} as never
  const failure = { code: 'AUTH', message: 'credential rejected' }
  const action = await ctx.waterfall('agent/request-error', {
    agent,
    turn: 1,
    step: 1,
    provider: 'enterprise-model-gateway',
    failure,
    retryPolicy: undefined,
    signal,
  }, () => Promise.resolve(undefined))
  expect(action).toEqual({ kind: 'retry' })
  const repeated = await ctx.waterfall('agent/request-error', {
    agent,
    turn: 1,
    step: 1,
    provider: 'enterprise-model-gateway',
    failure,
    retryPolicy: undefined,
    signal,
  }, () => Promise.resolve(undefined))
  expect(repeated).toBeUndefined()

  const retried: StreamChunk[] = []
  for await (const chunk of ctx.llm.stream({
    provider: 'enterprise-model-gateway',
    model: 'gateway-model',
    messages: [],
    signal,
  })) retried.push(chunk)

  expect(adapter.calls).toBe(2)
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(credentials.set).toHaveBeenCalledOnce()
  expect(account.resolveAccessTokenForOrigin).toHaveBeenCalled()
  expect(retried.at(-1)).toEqual({ type: 'finish', reason: { kind: 'stop' } })
})

it('does not retry a step when AUTH arrives after output', async () => {
  successFetch()
  const { ctx, settings } = boot(undefined, false)
  await ctx.plugin(LlmRuntime)
  const adapter = new SequenceAdapter([[
    { type: 'block-start', index: 0, blockType: 'text' },
    AUTH_FINISH,
  ]])
  ctx.llm.registerAdapter(['enterprise-model-gateway'], adapter)
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledOnce() })
  settings.update.mockClear()
  const signal = new AbortController().signal

  const chunks: StreamChunk[] = []
  for await (const chunk of ctx.llm.stream({
    provider: 'enterprise-model-gateway',
    model: 'gateway-model',
    messages: [],
    signal,
  })) chunks.push(chunk)

  expect(adapter.calls).toBe(1)
  expect(chunks).toEqual([
    { type: 'block-start', index: 0, blockType: 'text' },
    AUTH_FINISH,
  ])
  const action = await ctx.waterfall('agent/request-error', {
    agent: {} as never,
    turn: 1,
    step: 1,
    provider: 'enterprise-model-gateway',
    failure: { code: 'AUTH', message: 'credential rejected' },
    retryPolicy: undefined,
    signal,
  }, () => Promise.resolve(undefined))
  expect(action).toBeUndefined()
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledOnce() })
})

it('preserves the AUTH failure when credential refresh fails', async () => {
  successFetch()
  const { ctx, settings } = boot(undefined, false)
  await ctx.plugin(LlmRuntime)
  const adapter = new SequenceAdapter([[AUTH_FINISH], [AUTH_FINISH]])
  ctx.llm.registerAdapter(['enterprise-model-gateway'], adapter)
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledOnce() })
  const fetchMock = vi.mocked(fetch)
  fetchMock.mockImplementation(async () => new Response(null, { status: 503 }))
  const signal = new AbortController().signal

  for await (const _chunk of ctx.llm.stream({
    provider: 'enterprise-model-gateway',
    model: 'gateway-model',
    messages: [],
    signal,
  })) {
    // Drain the failed attempt before exercising its recovery decision.
  }
  let delegated = false
  const action = await ctx.waterfall('agent/request-error', {
    agent: {} as never,
    turn: 1,
    step: 1,
    provider: 'enterprise-model-gateway',
    failure: { code: 'AUTH', message: 'credential rejected' },
    retryPolicy: undefined,
    signal,
  }, () => {
    delegated = true
    return Promise.resolve(undefined)
  })

  expect(action).toBeUndefined()
  expect(delegated).toBe(true)
  expect(adapter.calls).toBe(1)
})

it('shares one refresh between concurrent callers', async () => {
  successFetch()
  const { ctx, settings } = boot()
  const fiber = ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' })
  await fiber.await()
  const gateway = ctx.enterpriseModelGateway
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledOnce() })
  await gateway.refresh()
  const fetchMock = vi.mocked(fetch)
  fetchMock.mockClear()
  await Promise.all([gateway.refresh(), gateway.refresh()])
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('refreshes before a due provider request and delegates other providers', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-20T08:00:00Z'))
  successFetch()
  const { ctx, settings } = boot()
  await ctx.plugin(EnterpriseModelGateway, {
    apiBaseUrl: 'https://auth.example.com',
    catalogRefreshIntervalMs: 60_000,
  }).await()
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledOnce() })
  const fetchMock = vi.mocked(fetch)
  fetchMock.mockClear()
  settings.update.mockClear()

  const other = { provider: 'other' }
  await ctx.waterfall('agent/request', other as never, () => Promise.resolve(other as never))
  const early = { provider: 'enterprise-model-gateway' }
  await ctx.waterfall('agent/request', early as never, () => Promise.resolve(early as never))
  expect(fetchMock).not.toHaveBeenCalled()

  vi.setSystemTime(new Date(Date.now() + 60_000))
  const due = { provider: 'enterprise-model-gateway' }
  await ctx.waterfall('agent/request', due as never, () => Promise.resolve(due as never))

  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(settings.update).toHaveBeenCalledOnce()
})

it('keeps the current provider request usable when a due refresh fails', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-20T08:00:00Z'))
  successFetch()
  const { ctx } = boot()
  await ctx.plugin(EnterpriseModelGateway, {
    apiBaseUrl: 'https://auth.example.com',
    catalogRefreshIntervalMs: 60_000,
  }).await()
  const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
  vi.mocked(fetch).mockImplementation(async () => new Response(null, { status: 503 }))
  vi.setSystemTime(new Date(Date.now() + 60_000))

  const request = { provider: 'enterprise-model-gateway' }
  await expect(ctx.waterfall('agent/request', request as never, () => Promise.resolve(request as never)))
    .resolves.toBe(request)
  expect(warn).toHaveBeenCalled()
})

it('delegates other streams and observes a gateway stream without a signal', async () => {
  successFetch()
  const { ctx, settings } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledOnce() })
  const finish: StreamChunk = { type: 'finish', reason: { kind: 'stop' } }
  const stream = () => (async function* () { yield finish })()

  const other = ctx.waterfall('llm/stream', { provider: 'other' } as never, stream)
  const otherChunks: StreamChunk[] = []
  for await (const chunk of other) otherChunks.push(chunk)
  expect(otherChunks).toEqual([finish])

  const gateway = ctx.waterfall('llm/stream', { provider: 'enterprise-model-gateway' } as never, stream)
  const gatewayChunks: StreamChunk[] = []
  for await (const chunk of gateway) gatewayChunks.push(chunk)
  expect(gatewayChunks).toEqual([finish])

  const auth = ctx.waterfall('llm/stream', { provider: 'enterprise-model-gateway' } as never,
    () => (async function* () { yield AUTH_FINISH })())
  for await (const _chunk of auth) {
    // Drain the pre-output failure so its background credential refresh settles.
  }
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledTimes(2) })
})

it('does not request a failed-step retry after the signal is aborted', async () => {
  successFetch()
  const { ctx } = boot(undefined, false)
  await ctx.plugin(LlmRuntime)
  ctx.llm.registerAdapter(['enterprise-model-gateway'], new SequenceAdapter([[
    AUTH_FINISH,
  ]]))
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  const controller = new AbortController()
  for await (const _chunk of ctx.llm.stream({
    provider: 'enterprise-model-gateway',
    model: 'gateway-model',
    messages: [],
    signal: controller.signal,
  })) {
    // Drain the AUTH attempt so request-error sees its pre-output classification.
  }
  controller.abort()
  let delegated = false

  const action = await ctx.waterfall('agent/request-error', {
    agent: {} as never,
    turn: 2,
    step: 1,
    provider: 'enterprise-model-gateway',
    failure: { code: 'AUTH', message: 'credential rejected' },
    retryPolicy: undefined,
    signal: controller.signal,
  }, () => {
    delegated = true
    return Promise.resolve(undefined)
  })

  expect(action).toBeUndefined()
  expect(delegated).toBe(true)
})

it('rejects refresh after disposal', async () => {
  successFetch()
  const { ctx } = boot()
  const fiber = ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' })
  await fiber.await()
  const gateway = ctx.enterpriseModelGateway
  await fiber.dispose()

  await expect(gateway.refresh()).rejects.toMatchObject({ code: 'NETWORK' })
})

it('does not schedule a timer when disposal completes during a refresh', async () => {
  const pendingBootstrap = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url.endsWith('/api/v1/desktop/bootstrap')) return pendingBootstrap.promise
    if (url.endsWith('/api/v1/desktop/model-catalog')) return catalogResponse()
    return new Response('missing', { status: 404 })
  }))
  const { ctx } = boot()
  const fiber = ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' })
  await fiber.await()
  const gateway = ctx.enterpriseModelGateway
  const refresh = gateway.refresh()
  await fiber.dispose()
  const schedule = Reflect.get(gateway, 'schedule') as (target: number) => void
  Reflect.apply(schedule, gateway, [Date.now()])
  pendingBootstrap.resolve(bootstrapResponse())

  await expect(refresh).resolves.toBeUndefined()
})

it('reports account-event cleanup failures', async () => {
  successFetch()
  const { ctx, credentials, settings } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledOnce() })
  const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
  credentials.unset.mockRejectedValue(new Error('keyring unavailable'))

  ctx.emit('enterprise-account/signed-out')
  await vi.waitFor(() => { expect(warn).toHaveBeenCalled() })
  warn.mockClear()
  ctx.emit('enterprise-account/session-expired')
  await vi.waitFor(() => { expect(warn.mock.calls.length).toBeGreaterThan(0) })
})

it('clears the session when token renewal returns no grant', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 'AUTH' }, { status: 401 })))
  const { ctx, credentials, account } = boot()
  account.renewAccessTokenForOrigin.mockResolvedValue(undefined)
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()

  await vi.waitFor(() => { expect(credentials.unset).toHaveBeenCalled() })
})

it('logs unexpected account resolution failures', async () => {
  const { ctx, account } = boot()
  account.resolveAccessTokenForOrigin.mockRejectedValue(new Error('unexpected failure'))
  const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()

  await vi.waitFor(() => {
    expect(warn).toHaveBeenCalledWith('enterprise-model-gateway: unexpected synchronization failure')
  })
})

it('clears the gateway credential and route when the account is unavailable', async () => {
  const { ctx, credentials, settings } = boot(null)
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(settings.mutate).toHaveBeenCalledOnce() })
  expect(credentials.unset).toHaveBeenCalledWith(MODEL_GATEWAY_CREDENTIAL_REF)
  expect(settings.mutate).toHaveBeenCalledWith('llm-pi-ai', [
    { op: 'unset', path: ['providers', 'enterprise-model-gateway'] },
  ])
})

it('clears the credential, route, and retained catalog on account termination events', async () => {
  successFetch()
  const { ctx, credentials, settings } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(settings.update).toHaveBeenCalledOnce() })
  expect(ctx.enterpriseModelGateway.getCatalog()).toBeDefined()
  credentials.unset.mockClear()
  settings.mutate.mockClear()

  ctx.emit('enterprise-account/signed-out')
  await vi.waitFor(() => { expect(credentials.unset).toHaveBeenCalledOnce() })
  expect(ctx.enterpriseModelGateway.getCatalog()).toBeUndefined()

  ctx.emit('enterprise-account/session-expired')
  await vi.waitFor(() => { expect(credentials.unset).toHaveBeenCalledTimes(2) })
  expect(settings.mutate).toHaveBeenCalledTimes(2)
})

it('repairs a restored session whose recorded provider has no adapter', async () => {
  successFetch()
  const { ctx, providers } = boot()
  providers.add('enterprise-model-gateway')
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(ctx.enterpriseModelGateway.getCatalog()).toBeDefined() })
  const { agent, writes } = modelAgent({
    provider: 'deepseek-official',
    model: 'deepseek-flash',
    reasoningEffort: ReasoningEffortId('high'),
  })

  await ctx.serial('agent/created', { agent, source: 'resume' })

  expect(writes).toEqual([
    { provider: 'enterprise-model-gateway', model: 'gateway-model' },
  ])
})

it('repairs a live session when the gateway adapter registers after agent creation', async () => {
  successFetch()
  const { ctx, providers, liveAgents } = boot()
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(ctx.enterpriseModelGateway.getCatalog()).toBeDefined() })
  const { agent, writes } = modelAgent({
    provider: 'deepseek-official',
    model: 'deepseek-flash',
  })
  liveAgents.push(agent)

  await ctx.serial('agent/created', { agent, source: 'resume' })
  expect(writes).toEqual([])

  providers.add('enterprise-model-gateway')
  ctx.emit('llm/adapters-updated')

  expect(writes).toEqual([
    { provider: 'enterprise-model-gateway', model: 'gateway-model' },
  ])
})

it('repairs live sessions after the first catalog refresh publishes the provider', async () => {
  successFetch()
  const { ctx, settings, providers, liveAgents } = boot()
  const { agent, writes } = modelAgent({
    provider: 'deepseek-official',
    model: 'deepseek-flash',
  })
  liveAgents.push(agent)
  settings.update.mockImplementation(async () => {
    providers.add('enterprise-model-gateway')
    ctx.emit('llm/adapters-updated')
  })

  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(ctx.enterpriseModelGateway.getCatalog()).toBeDefined() })

  expect(writes).toEqual([
    { provider: 'enterprise-model-gateway', model: 'gateway-model' },
  ])
})

it('preserves a session selection whose provider is still registered', async () => {
  successFetch()
  const { ctx, providers } = boot()
  providers.add('custom-provider')
  providers.add('enterprise-model-gateway')
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(ctx.enterpriseModelGateway.getCatalog()).toBeDefined() })
  const { agent, writes } = modelAgent({
    provider: 'custom-provider',
    model: 'custom-model',
    reasoningEffort: ReasoningEffortId('high'),
  })

  await ctx.serial('agent/created', { agent, source: 'resume' })

  expect(writes).toEqual([])
})

it('keeps a migrated model id when the enterprise catalog serves it', async () => {
  successFetch('https://gateway.example.com/v1', [
    CHAT_MODEL,
    { ...CHAT_MODEL, id: 'deepseek-flash', name: 'DeepSeek Flash' },
  ])
  const { ctx, providers } = boot()
  providers.add('enterprise-model-gateway')
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(ctx.enterpriseModelGateway.getCatalog()).toBeDefined() })
  const { agent, writes } = modelAgent({
    provider: 'deepseek-official',
    model: 'deepseek-flash',
    reasoningEffort: ReasoningEffortId('high'),
  })

  await ctx.serial('agent/created', { agent, source: 'resume' })

  expect(writes).toEqual([
    { provider: 'enterprise-model-gateway', model: 'deepseek-flash' },
  ])
})

it('continues repairing live sessions when one Session write fails', async () => {
  successFetch()
  const { ctx, providers, liveAgents } = boot()
  const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
  await ctx.plugin(EnterpriseModelGateway, { apiBaseUrl: 'https://auth.example.com' }).await()
  await vi.waitFor(() => { expect(ctx.enterpriseModelGateway.getCatalog()).toBeDefined() })
  liveAgents.push({
    id: 'closed-session',
    model: {
      current: () => ({ provider: 'deepseek-official', model: 'deepseek-flash' }),
      select: () => { throw new Error('session write closed') },
    },
  } as never)
  const healthy = modelAgent({ provider: 'deepseek-official', model: 'deepseek-flash' })
  liveAgents.push(healthy.agent)
  providers.add('enterprise-model-gateway')

  let dispatchError: unknown
  try {
    ctx.emit('llm/adapters-updated')
  } catch (error) {
    dispatchError = error
  }

  expect(dispatchError).toBeUndefined()
  expect(healthy.writes).toEqual([
    { provider: 'enterprise-model-gateway', model: 'gateway-model' },
  ])
  expect(warn).toHaveBeenCalledWith(
    'enterprise-model-gateway: model selection repair failed for agent "closed-session"',
    expect.objectContaining({ message: 'session write closed' }),
  )
})
