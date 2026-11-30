/** Enterprise Desktop model-gateway credentials and platform model-catalog protocols. */
import { HarnessError } from '@deepseek-ai/dsh-error'
import { z } from 'zod'

const bootstrapResponse = z.object({
  code: z.string(),
  message: z.string(),
  data: z.object({
    sub: z.string().min(1),
    tenantId: z.string().min(1),
    modelGateway: z.object({
      baseUrl: z.url(),
      apiKey: z.string().regex(/^[\x21-\x7e]+$/u),
      expiresAt: z.iso.datetime().nullable().optional(),
      configVersion: z.string().min(1),
    }),
  }),
})

/** One model input or output modality reported by the platform catalog. */
export type EnterpriseModelModality = 'text' | 'image' | 'audio' | 'video'

/** One reasoning level accepted by the pi-ai model profile. */
export type EnterpriseReasoningEffort = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/** One model's supported task capabilities. */
export interface EnterpriseModelCapabilities {
  readonly chat: boolean
  readonly toolCalling: boolean
  readonly reasoning: boolean
  readonly imageGeneration: boolean
  readonly videoGeneration: boolean
}

/** One model's reasoning defaults and wire-level effort mapping. */
export interface EnterpriseModelReasoning {
  readonly defaultEffort: EnterpriseReasoningEffort
  readonly efforts: Partial<Record<EnterpriseReasoningEffort, string | null>>
}

/** One platform-approved model and the capabilities used to project it. */
export interface EnterpriseCatalogModel {
  readonly id: string
  readonly name?: string | undefined
  readonly selectableInChat: boolean
  readonly capabilities: EnterpriseModelCapabilities
  readonly inputModalities: readonly EnterpriseModelModality[]
  readonly outputModalities: readonly EnterpriseModelModality[]
  readonly contextWindow?: number | undefined
  readonly maxOutputTokens?: number | undefined
  readonly reasoning?: EnterpriseModelReasoning | undefined
}

/** Complete platform-wide model catalog returned by the enterprise API. */
export interface EnterpriseModelCatalog {
  readonly catalogVersion: string
  readonly models: readonly EnterpriseCatalogModel[]
}

/** Validated gateway connection facts returned by the bootstrap endpoint. */
export interface EnterpriseGatewayCredentials {
  readonly baseUrl: string
  readonly apiKey: string
  readonly expiresAt: number | null
  readonly configVersion: string
  readonly subject: string
  readonly tenantId: string
}

const modalities = z.enum(['text', 'image', 'audio', 'video'])
const modalityList = z.array(modalities).min(1)
  .refine(values => new Set(values).size === values.length, 'modalities must be unique')
const reasoningEffort = z.enum(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])
const reasoning = z.object({
  defaultEffort: reasoningEffort,
  efforts: z.partialRecord(reasoningEffort, z.string().min(1).nullable()),
}).superRefine((value, context) => {
  if (!(value.defaultEffort in value.efforts)) {
    context.addIssue({
      code: 'custom',
      path: ['defaultEffort'],
      message: 'defaultEffort must name one of the declared efforts',
    })
  }
  if (Object.keys(value.efforts).every(level => level === 'off')) {
    context.addIssue({
      code: 'custom',
      path: ['efforts'],
      message: 'reasoning efforts must include a level beyond off',
    })
  }
})
const capabilities = z.object({
  chat: z.boolean(),
  toolCalling: z.boolean(),
  reasoning: z.boolean(),
  imageGeneration: z.boolean(),
  videoGeneration: z.boolean(),
})
const catalogModel = z.object({
  id: z.string().min(1),
  name: z.string().min(1).optional(),
  selectableInChat: z.boolean(),
  capabilities,
  inputModalities: modalityList,
  outputModalities: modalityList,
  contextWindow: z.number().int().positive().optional(),
  maxOutputTokens: z.number().int().positive().optional(),
  reasoning: reasoning.optional(),
}).superRefine((model, context) => {
  const mismatch = (condition: boolean, path: string, message: string): void => {
    if (condition) context.addIssue({ code: 'custom', path: [path], message })
  }
  mismatch(model.selectableInChat && !model.capabilities.chat,
    'selectableInChat', 'selectableInChat requires chat capability')
  mismatch(model.capabilities.toolCalling && !model.capabilities.chat,
    'capabilities.toolCalling', 'toolCalling requires chat capability')
  mismatch(model.capabilities.chat && !model.inputModalities.includes('text'),
    'inputModalities', 'chat models must accept text input')
  mismatch(model.capabilities.chat && model.inputModalities.some(modality => modality !== 'text' && modality !== 'image'),
    'inputModalities', 'chat models support only text and image input')
  mismatch(model.capabilities.chat && !model.outputModalities.includes('text'),
    'outputModalities', 'chat models must produce text output')
  mismatch(model.capabilities.chat && model.contextWindow === undefined,
    'contextWindow', 'chat models require contextWindow')
  mismatch(model.capabilities.chat && model.maxOutputTokens === undefined,
    'maxOutputTokens', 'chat models require maxOutputTokens')
  mismatch(model.capabilities.reasoning && model.reasoning === undefined,
    'reasoning', 'reasoning models require reasoning metadata')
  mismatch(!model.capabilities.reasoning && model.reasoning !== undefined,
    'reasoning', 'non-reasoning models must omit reasoning metadata')
  mismatch(model.capabilities.imageGeneration && !model.outputModalities.includes('image'),
    'capabilities.imageGeneration', 'image generation requires image output')
  mismatch(model.capabilities.videoGeneration && !model.outputModalities.includes('video'),
    'capabilities.videoGeneration', 'video generation requires video output')
})
const catalogModels = z.array(catalogModel).min(1).max(1_000).superRefine((models, context) => {
  const seen = new Set<string>()
  for (const [index, model] of models.entries()) {
    if (seen.has(model.id)) {
      context.addIssue({ code: 'custom', path: [index, 'id'], message: 'model ids must be unique' })
    }
    seen.add(model.id)
  }
})
const catalogResponse = z.object({
  code: z.string(),
  message: z.string(),
  data: z.object({
    modelCatalog: z.object({
      catalogVersion: z.string().min(1),
      models: catalogModels,
    }),
  }),
})

function parse<T>(schema: z.ZodType<T>, value: unknown, message: string): T {
  const result = schema.safeParse(value)
  if (!result.success) throw new EnterpriseGatewayError('PROTOCOL', message, { cause: result.error })
  return result.data
}

/** Stable model-gateway failure classes. */
export type EnterpriseGatewayErrorCode =
  | 'AUTH'
  | 'GATEWAY_AUTH'
  | 'SCOPE'
  | 'DISABLED'
  | 'NOT_PROVISIONED'
  | 'KEY_EXPIRED'
  | 'UPSTREAM'
  | 'CATALOG_UNAVAILABLE'
  | 'MEDIA_MODEL_UNAVAILABLE'
  | 'MEDIA_REJECTED'
  | 'MEDIA_FAILED'
  | 'MEDIA_UNAVAILABLE'
  | 'MEDIA_TIMEOUT'
  | 'MEDIA_RESPONSE_INVALID'
  | 'NO_RESPONSE'
  | 'NETWORK'
  | 'PROTOCOL'
  | 'IDENTITY_MISMATCH'
  | 'EMPTY_CATALOG'
  | 'NO_SESSION'

/** Safe model-gateway failure with a machine-routable class. */
export class EnterpriseGatewayError extends HarnessError {
  /**
   * @param code - safe failure class.
   * @param message - non-secret diagnostic.
   * @param options - preserved transport or validation cause.
   */
  constructor(code: EnterpriseGatewayErrorCode, message: string, options?: ErrorOptions) {
    super(message, code, options)
  }
}

function endpoint(origin: string, path: string): string {
  return new URL(path, origin.endsWith('/') ? origin : `${origin}/`).href
}

function requestSignal(timeoutMs: number): AbortSignal {
  return AbortSignal.timeout(timeoutMs)
}

async function responseJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch (error) {
    throw new EnterpriseGatewayError('PROTOCOL', 'Model-gateway response was not JSON', { cause: error })
  }
}

async function request(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  try {
    return await fetch(url, { ...init, redirect: 'error', signal: requestSignal(timeoutMs) })
  } catch (error) {
    if (error instanceof TypeError) {
      throw new EnterpriseGatewayError('NO_RESPONSE', 'Model-gateway request returned no response', { cause: error })
    }
    throw new EnterpriseGatewayError('NETWORK', 'Model-gateway request failed', { cause: error })
  }
}

type GatewayOperation = 'bootstrap' | 'catalog'

function gatewayFailure(
  status: number,
  serverCode: string | undefined,
  operation: GatewayOperation,
): EnterpriseGatewayError {
  if (status === 401) return new EnterpriseGatewayError('AUTH', 'Model-gateway authentication was rejected')
  if (status === 403 && serverCode === 'A0312') {
    return new EnterpriseGatewayError('SCOPE', 'OIDC access token lacks the model_gateway scope')
  }
  if (status === 403 || serverCode === 'B0471') {
    return new EnterpriseGatewayError('DISABLED', 'Model service is disabled for this tenant account')
  }
  if (status === 404 || serverCode === 'B0463') {
    return new EnterpriseGatewayError('NOT_PROVISIONED', operation === 'catalog'
      ? 'Platform model catalog is not provisioned'
      : 'Model gateway is not provisioned for this tenant')
  }
  if (serverCode === 'B0462') return new EnterpriseGatewayError('DISABLED', 'Model gateway is disabled')
  if (operation === 'catalog' && status >= 500) {
    return new EnterpriseGatewayError('CATALOG_UNAVAILABLE', 'Platform model catalog is temporarily unavailable')
  }
  if (operation === 'bootstrap' && serverCode === 'B0476') {
    return new EnterpriseGatewayError('KEY_EXPIRED', 'Model-gateway key expired')
  }
  if (operation === 'bootstrap' && (status === 502 || serverCode === 'B0466')) {
    return new EnterpriseGatewayError('UPSTREAM', 'Model-gateway renewal failed')
  }
  return new EnterpriseGatewayError('NETWORK', `Model-gateway endpoint returned HTTP ${String(status)}`)
}

async function failure(response: Response, operation: GatewayOperation): Promise<EnterpriseGatewayError> {
  let serverCode: string | undefined
  try {
    serverCode = serverErrorCode(await response.json())
  } catch (_invalidErrorBody) {
    // A non-JSON error body still maps by HTTP status without exposing its contents.
  }
  return gatewayFailure(response.status, serverCode, operation)
}

function serverErrorCode(body: unknown): string | undefined {
  return typeof body === 'object' && body !== null && 'code' in body && typeof body.code === 'string'
    ? body.code
    : undefined
}

function gatewayBaseURL(value: string): string {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new EnterpriseGatewayError('PROTOCOL', 'Model-gateway baseUrl must be an HTTP(S) URL without credentials, query, or fragment')
  }
  const normalized = value.replace(/\/+$/u, '')
  if (!new URL(normalized).pathname.endsWith('/v1')) {
    throw new EnterpriseGatewayError('PROTOCOL', 'Model-gateway baseUrl must end with /v1')
  }
  return normalized
}

/**
 * Fetch and validate the authenticated gateway connection from bootstrap.
 * @param input - enterprise API origin, access token, authenticated identity, and request deadline.
 * @returns validated gateway endpoint, credential, and key lifecycle.
 */
export async function fetchEnterpriseGatewayCredentials(input: {
  readonly apiBaseUrl: string
  readonly accessToken: string
  readonly expectedSubject: string
  readonly expectedTenant: string
  readonly timeoutMs: number
}): Promise<EnterpriseGatewayCredentials> {
  const bootstrap = await request(endpoint(input.apiBaseUrl, '/api/v1/desktop/bootstrap'), {
    method: 'GET',
    headers: { accept: 'application/json', authorization: `Bearer ${input.accessToken}` },
  }, input.timeoutMs)
  if (!bootstrap.ok) throw await failure(bootstrap, 'bootstrap')
  const parsed = parse(bootstrapResponse, await responseJson(bootstrap), 'Model-gateway bootstrap response is invalid')
  if (parsed.code !== '00000') throw new EnterpriseGatewayError('PROTOCOL', `Model-gateway bootstrap failed with code ${parsed.code}`)
  if (parsed.data.sub !== input.expectedSubject || parsed.data.tenantId !== input.expectedTenant) {
    throw new EnterpriseGatewayError('IDENTITY_MISMATCH', 'Model-gateway bootstrap identity differs from the authenticated account')
  }
  const gateway = parsed.data.modelGateway
  const baseUrl = gatewayBaseURL(gateway.baseUrl)
  const expiresAt = gateway.expiresAt === undefined || gateway.expiresAt === null
    ? null
    : Date.parse(gateway.expiresAt)
  if (expiresAt !== null && (!Number.isFinite(expiresAt) || expiresAt <= Date.now())) {
    throw new EnterpriseGatewayError('KEY_EXPIRED', 'Model-gateway returned an expired key')
  }
  return {
    baseUrl,
    apiKey: gateway.apiKey,
    expiresAt,
    configVersion: gateway.configVersion,
    subject: parsed.data.sub,
    tenantId: parsed.data.tenantId,
  }
}

/**
 * Fetch and validate the platform-wide enterprise model catalog.
 * @param input - enterprise API origin, access token, and request deadline.
 * @returns validated platform catalog.
 */
export async function fetchEnterpriseModelCatalog(input: {
  readonly apiBaseUrl: string
  readonly accessToken: string
  readonly timeoutMs: number
}): Promise<EnterpriseModelCatalog> {
  const response = await request(endpoint(input.apiBaseUrl, '/api/v1/desktop/model-catalog'), {
    method: 'GET',
    headers: { accept: 'application/json', authorization: `Bearer ${input.accessToken}` },
  }, input.timeoutMs)
  if (!response.ok) throw await failure(response, 'catalog')
  const parsed = parse(catalogResponse, await responseJson(response), 'Model catalog response is invalid')
  if (parsed.code !== '00000') throw new EnterpriseGatewayError('PROTOCOL', `Model catalog failed with code ${parsed.code}`)
  return parsed.data.modelCatalog
}
