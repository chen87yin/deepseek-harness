// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  EnterpriseGatewayError,
  fetchEnterpriseGatewayCredentials,
  fetchEnterpriseModelCatalog,
} from '../src/protocol.ts'

const CREDENTIAL_INPUT = {
  apiBaseUrl: 'https://auth.example.com',
  accessToken: 'access-token',
  expectedSubject: 'user-10001',
  expectedTenant: 'tenant-a',
  timeoutMs: 1_000,
} as const

const CATALOG_INPUT = {
  apiBaseUrl: 'https://auth.example.com',
  accessToken: 'access-token',
  timeoutMs: 1_000,
} as const

function bootstrap(key = 'sk-model', subject = 'user-10001'): Response {
  return Response.json({
    code: '00000',
    message: 'success',
    data: {
      sub: subject,
      tenantId: 'tenant-a',
      modelGateway: {
        baseUrl: 'https://gateway.example.com/v1/',
        apiKey: key,
        expiresAt: '2099-01-01T00:00:00Z',
        configVersion: '2026-11-20.1',
      },
    },
  })
}

function catalog() {
  return {
    code: '00000',
    message: 'success',
    data: {
      modelCatalog: {
        catalogVersion: 'platform-catalog-1',
        models: [
          {
            id: 'chat-model',
            name: 'Chat Model',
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
          },
          {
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
          },
          {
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
          },
        ],
      },
    },
  }
}

function requestUrl(input: string | URL | Request): string {
  return input instanceof Request ? input.url : input.toString()
}

afterEach(() => { vi.unstubAllGlobals() })

describe('enterprise model-gateway credentials', () => {
  it('verifies identity and returns only the gateway credential facts', async () => {
    const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => bootstrap())
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchEnterpriseGatewayCredentials(CREDENTIAL_INPUT)).resolves.toEqual({
      baseUrl: 'https://gateway.example.com/v1',
      apiKey: 'sk-model',
      expiresAt: Date.parse('2099-01-01T00:00:00Z'),
      configVersion: '2026-11-20.1',
      subject: 'user-10001',
      tenantId: 'tenant-a',
    })
    expect(fetchMock.mock.calls.map(([url]) => requestUrl(url))).toEqual([
      'https://auth.example.com/api/v1/desktop/bootstrap',
    ])
    expect(new Headers(vi.mocked(fetch).mock.calls[0]![1]!.headers).get('authorization')).toBe('Bearer access-token')
  })

  it('fails closed when bootstrap identity differs from the authenticated account', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => bootstrap('sk-model', 'another-user')))
    await expect(fetchEnterpriseGatewayCredentials(CREDENTIAL_INPUT)).rejects.toMatchObject({
      code: 'IDENTITY_MISMATCH',
    } satisfies Partial<EnterpriseGatewayError>)
  })

  it('rejects an invalid gateway base URL before returning credentials', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      code: '00000',
      message: 'success',
      data: {
        sub: 'user-10001',
        tenantId: 'tenant-a',
        modelGateway: {
          baseUrl: 'https://gateway.example.com/api',
          apiKey: 'sk-model',
          expiresAt: null,
          configVersion: 'v1',
        },
      },
    })))
    await expect(fetchEnterpriseGatewayCredentials(CREDENTIAL_INPUT)).rejects.toMatchObject({ code: 'PROTOCOL' })
  })

  it('rejects a non-HTTP gateway URL', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      code: '00000',
      message: 'success',
      data: {
        sub: 'user-10001',
        tenantId: 'tenant-a',
        modelGateway: {
          baseUrl: 'ftp://gateway.example.com/v1',
          apiKey: 'sk-model',
          expiresAt: null,
          configVersion: 'v1',
        },
      },
    })))
    await expect(fetchEnterpriseGatewayCredentials(CREDENTIAL_INPUT)).rejects.toMatchObject({ code: 'PROTOCOL' })
  })

  it('accepts a missing gateway key expiry', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      code: '00000',
      message: 'success',
      data: {
        sub: 'user-10001',
        tenantId: 'tenant-a',
        modelGateway: {
          baseUrl: 'https://gateway.example.com/v1',
          apiKey: 'sk-model',
          expiresAt: null,
          configVersion: 'v1',
        },
      },
    })))
    await expect(fetchEnterpriseGatewayCredentials(CREDENTIAL_INPUT)).resolves.toMatchObject({
      expiresAt: null,
    })
  })

  it('rejects an expired gateway key', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      code: '00000',
      message: 'success',
      data: {
        sub: 'user-10001',
        tenantId: 'tenant-a',
        modelGateway: {
          baseUrl: 'https://gateway.example.com/v1',
          apiKey: 'sk-model',
          expiresAt: '2000-01-01T00:00:00Z',
          configVersion: 'v1',
        },
      },
    })))
    await expect(fetchEnterpriseGatewayCredentials(CREDENTIAL_INPUT)).rejects.toMatchObject({ code: 'KEY_EXPIRED' })
  })

  it('maps bootstrap business failures', async () => {
    const cases = [
      [401, { code: 'AUTH' }, 'AUTH'],
      [403, { code: 'A0312' }, 'SCOPE'],
      [403, { code: 'B0471' }, 'DISABLED'],
      [404, { code: 'B0463' }, 'NOT_PROVISIONED'],
      [409, { code: 'B0476' }, 'KEY_EXPIRED'],
      [409, { code: 'B0462' }, 'DISABLED'],
      [502, { code: 'B0466' }, 'UPSTREAM'],
      [418, { message: 'teapot' }, 'NETWORK'],
    ] as const
    for (const [status, body, code] of cases) {
      vi.stubGlobal('fetch', vi.fn(async () => Response.json(body, { status })))
      await expect(fetchEnterpriseGatewayCredentials(CREDENTIAL_INPUT)).rejects.toMatchObject({ code })
      vi.unstubAllGlobals()
    }
  })

  it('maps a non-JSON error body by HTTP status', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not-json', { status: 401 })))
    await expect(fetchEnterpriseGatewayCredentials(CREDENTIAL_INPUT)).rejects.toMatchObject({ code: 'AUTH' })
  })

  it('maps a network failure to a typed error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('socket failed') }))
    await expect(fetchEnterpriseGatewayCredentials(CREDENTIAL_INPUT)).rejects.toMatchObject({ code: 'NETWORK' })
  })

  it('distinguishes a request without a response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed') }))
    await expect(fetchEnterpriseGatewayCredentials(CREDENTIAL_INPUT)).rejects.toMatchObject({ code: 'NO_RESPONSE' })
  })

  it('rejects a non-JSON success response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not-json')))
    await expect(fetchEnterpriseGatewayCredentials(CREDENTIAL_INPUT)).rejects.toMatchObject({ code: 'PROTOCOL' })
  })

  it('rejects a non-success envelope code', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      code: 'B9999',
      message: 'failed',
      data: {
        sub: 'user-10001',
        tenantId: 'tenant-a',
        modelGateway: {
          baseUrl: 'https://gateway.example.com/v1',
          apiKey: 'sk-model',
          expiresAt: null,
          configVersion: 'v1',
        },
      },
    })))
    await expect(fetchEnterpriseGatewayCredentials(CREDENTIAL_INPUT)).rejects.toMatchObject({ code: 'PROTOCOL' })
  })
})

describe('enterprise platform model catalog', () => {
  it('returns the complete platform catalog without identity or credentials', async () => {
    const response = catalog()
    const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => Response.json(response))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchEnterpriseModelCatalog(CATALOG_INPUT)).resolves.toEqual(response.data.modelCatalog)
    expect(fetchMock.mock.calls.map(([url]) => requestUrl(url))).toEqual([
      'https://auth.example.com/api/v1/desktop/model-catalog',
    ])
    expect(new Headers(vi.mocked(fetch).mock.calls[0]![1]!.headers).get('authorization')).toBe('Bearer access-token')
  })

  it('preserves an issuer path with a trailing slash in the endpoint URL', async () => {
    const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => Response.json(catalog()))
    vi.stubGlobal('fetch', fetchMock)

    await fetchEnterpriseModelCatalog({ ...CATALOG_INPUT, apiBaseUrl: 'https://auth.example.com/' })

    expect(fetchMock.mock.calls.map(([url]) => requestUrl(url))).toEqual([
      'https://auth.example.com/api/v1/desktop/model-catalog',
    ])
  })

  it('maps catalog business failures', async () => {
    const cases = [
      [401, { code: 'AUTH' }, 'AUTH'],
      [403, { code: 'A0312' }, 'SCOPE'],
      [403, { code: 'B0471' }, 'DISABLED'],
      [404, { code: 'B0463' }, 'NOT_PROVISIONED'],
      [409, { code: 'B0462' }, 'DISABLED'],
      [503, { code: 'UPSTREAM' }, 'CATALOG_UNAVAILABLE'],
      [418, { message: 'teapot' }, 'NETWORK'],
    ] as const
    for (const [status, body, code] of cases) {
      vi.stubGlobal('fetch', vi.fn(async () => Response.json(body, { status })))
      await expect(fetchEnterpriseModelCatalog(CATALOG_INPUT)).rejects.toMatchObject({ code })
      vi.unstubAllGlobals()
    }
  })

  it('rejects a non-success catalog envelope code', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      code: 'B9999',
      message: 'failed',
      data: catalog().data,
    })))
    await expect(fetchEnterpriseModelCatalog(CATALOG_INPUT)).rejects.toMatchObject({ code: 'PROTOCOL' })
  })

  it('rejects a non-JSON catalog success response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not-json')))
    await expect(fetchEnterpriseModelCatalog(CATALOG_INPUT)).rejects.toMatchObject({ code: 'PROTOCOL' })
  })

  it.each([
    ['empty catalog', (value: ReturnType<typeof catalog>) => { value.data.modelCatalog.models = [] }],
    ['duplicate model id', (value: ReturnType<typeof catalog>) => { value.data.modelCatalog.models[1]!.id = 'chat-model' }],
    ['duplicate modality', (value: ReturnType<typeof catalog>) => { value.data.modelCatalog.models[0]!.inputModalities = ['text', 'text'] }],
    ['empty modality list', (value: ReturnType<typeof catalog>) => { value.data.modelCatalog.models[0]!.outputModalities = [] }],
    ['invalid modality', (value: ReturnType<typeof catalog>) => {
      Reflect.set(value.data.modelCatalog.models[0]!, 'inputModalities', ['code'])
    }],
    ['chat hidden without chat capability', (value: ReturnType<typeof catalog>) => {
      value.data.modelCatalog.models[1]!.selectableInChat = true
    }],
    ['tool calling without chat', (value: ReturnType<typeof catalog>) => {
      value.data.modelCatalog.models[1]!.capabilities.toolCalling = true
    }],
    ['chat without text input', (value: ReturnType<typeof catalog>) => { value.data.modelCatalog.models[0]!.inputModalities = ['image'] }],
    ['chat with unsupported input', (value: ReturnType<typeof catalog>) => {
      value.data.modelCatalog.models[0]!.inputModalities = ['text', 'audio']
    }],
    ['chat without text output', (value: ReturnType<typeof catalog>) => { value.data.modelCatalog.models[0]!.outputModalities = ['image'] }],
    ['chat without context window', (value: ReturnType<typeof catalog>) => {
      Reflect.deleteProperty(value.data.modelCatalog.models[0]!, 'contextWindow')
    }],
    ['chat without output-token cap', (value: ReturnType<typeof catalog>) => {
      Reflect.deleteProperty(value.data.modelCatalog.models[0]!, 'maxOutputTokens')
    }],
    ['reasoning without metadata', (value: ReturnType<typeof catalog>) => {
      Reflect.deleteProperty(value.data.modelCatalog.models[0]!, 'reasoning')
    }],
    ['reasoning metadata on non-reasoning model', (value: ReturnType<typeof catalog>) => {
      Reflect.set(value.data.modelCatalog.models[1]!, 'reasoning', {
        defaultEffort: 'low',
        efforts: { low: 'low' },
      })
    }],
    ['default effort absent from efforts', (value: ReturnType<typeof catalog>) => {
      value.data.modelCatalog.models[0]!.reasoning!.defaultEffort = 'max'
    }],
    ['reasoning without a non-off level', (value: ReturnType<typeof catalog>) => {
      Reflect.set(value.data.modelCatalog.models[0]!, 'reasoning', {
        defaultEffort: 'off',
        efforts: { off: null },
      })
    }],
    ['image generation without image output', (value: ReturnType<typeof catalog>) => {
      value.data.modelCatalog.models[1]!.outputModalities = ['text']
    }],
    ['video generation without video output', (value: ReturnType<typeof catalog>) => {
      value.data.modelCatalog.models[2]!.outputModalities = ['text']
    }],
    ['invalid capacity', (value: ReturnType<typeof catalog>) => {
      value.data.modelCatalog.models[0]!.contextWindow = 0
    }],
  ])('rejects %s', async (_name, mutate) => {
    const response = catalog()
    mutate(response)
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(response)))
    await expect(fetchEnterpriseModelCatalog(CATALOG_INPUT)).rejects.toMatchObject({ code: 'PROTOCOL' })
  })
})
