/** OpenAI-compatible image generation over one enterprise gateway credential. */
import { Buffer } from 'node:buffer'
import { z } from 'zod'
import { EnterpriseGatewayError } from './protocol.ts'

const MAX_IMAGE_RESPONSE_BYTES = 64 * 1024 * 1024
const MAX_IMAGE_BYTES = 32 * 1024 * 1024
const MAX_IMAGES = 16

/** Image media types accepted by the durable attachment service. */
export type GeneratedImageMediaType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'

/** One generated image returned by the enterprise gateway. */
export interface GeneratedImage {
  readonly data: Uint8Array
  readonly mediaType: GeneratedImageMediaType
  readonly revisedPrompt?: string
}

/** One image-generation request made after model selection. */
export interface GatewayImageRequest {
  readonly baseUrl: string
  readonly apiKey: string
  readonly model: string
  readonly prompt: string
  readonly size?: string
  readonly timeoutMs: number
  readonly signal?: AbortSignal
}

/** One source image uploaded through the OpenAI-compatible image-edit endpoint. */
export interface GatewayImageInput {
  readonly data: Uint8Array
  readonly mediaType: GeneratedImageMediaType
  readonly name?: string
}

/** One image-edit request made after model and conversation-image selection. */
export interface GatewayImageEditRequest extends GatewayImageRequest {
  readonly images: readonly GatewayImageInput[]
}

/** Internal byte bounds overridden by focused tests. */
export interface GatewayImageLimits {
  readonly maxResponseBytes?: number
  readonly maxImageBytes?: number
}

const imageItem = z.object({
  b64_json: z.string().min(1).optional(),
  url: z.url().optional(),
  revised_prompt: z.string().optional(),
}).refine(value => value.b64_json !== undefined || value.url !== undefined, {
  message: 'image entry requires b64_json or url',
})

const imageResponse = z.object({
  data: z.array(imageItem).min(1).max(MAX_IMAGES),
})

function responseSignal(timeoutMs: number, caller?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs)
  return caller === undefined ? timeout : AbortSignal.any([caller, timeout])
}

function requestFailure(error: unknown, signal: AbortSignal, caller: AbortSignal | undefined, message: string): never {
  if (caller?.aborted === true) caller.throwIfAborted()
  if (signal.aborted) {
    throw new EnterpriseGatewayError('MEDIA_TIMEOUT', 'Image generation timed out', { cause: error })
  }
  throw new EnterpriseGatewayError('MEDIA_UNAVAILABLE', message, { cause: error })
}

/**
 * Read one response body without crossing a byte ceiling.
 * @param response - response whose stream and declared length are checked.
 * @param maximum - largest accepted body size.
 * @returns the complete bounded bytes.
 */
export async function readBoundedImageBytes(response: Response, maximum: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maximum) {
    throw new EnterpriseGatewayError('MEDIA_RESPONSE_INVALID', 'Image response exceeded the safety size limit')
  }
  if (response.body === null) {
    throw new EnterpriseGatewayError('MEDIA_RESPONSE_INVALID', 'Image response had no body')
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maximum) {
        await reader.cancel()
        throw new EnterpriseGatewayError('MEDIA_RESPONSE_INVALID', 'Image response exceeded the safety size limit')
      }
      chunks.push(value)
    }
  } catch (error) {
    if (error instanceof EnterpriseGatewayError) throw error
    await reader.cancel().catch((_cancelFailed: unknown) => {
      // The original stream failure remains the actionable error.
    })
    throw error
  } finally {
    reader.releaseLock()
  }
  const result = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.byteLength
  }
  return result
}

function imageMediaType(bytes: Uint8Array): GeneratedImageMediaType {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 6) {
    const header = new TextDecoder('latin1').decode(bytes.subarray(0, 12))
    if (header.startsWith('GIF87a') || header.startsWith('GIF89a')) return 'image/gif'
    if (bytes.length >= 12 && header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') return 'image/webp'
  }
  throw new EnterpriseGatewayError('MEDIA_RESPONSE_INVALID', 'Image response used an unsupported image format')
}

function base64Bytes(value: string): Uint8Array {
  const encoded = value.startsWith('data:') ? value.slice(value.indexOf(',') + 1) : value
  const compact = encoded.replace(/\s/gu, '')
  if (compact === '' || compact.length % 4 !== 0
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(compact)) {
    throw new EnterpriseGatewayError('MEDIA_RESPONSE_INVALID', 'Image response contained invalid base64 data')
  }
  return new Uint8Array(Buffer.from(compact, 'base64'))
}

async function downloadImage(
  value: string,
  signal: AbortSignal,
  caller: AbortSignal | undefined,
  fetchImpl: typeof fetch,
  maximum: number,
): Promise<Uint8Array> {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') {
    throw new EnterpriseGatewayError('MEDIA_RESPONSE_INVALID', 'Image result URL must use HTTPS without credentials')
  }
  let response: Response
  try {
    response = await fetchImpl(url, { redirect: 'error', signal })
  } catch (error) {
    requestFailure(error, signal, caller, 'Generated image could not be downloaded')
  }
  if (!response.ok) {
    throw new EnterpriseGatewayError('MEDIA_UNAVAILABLE', `Generated image download returned HTTP ${String(response.status)}`)
  }
  try {
    return await readBoundedImageBytes(response, maximum)
  } catch (error) {
    if (error instanceof EnterpriseGatewayError) throw error
    requestFailure(error, signal, caller, 'Generated image could not be downloaded')
  }
}

type ImageOperation = 'generation' | 'edit'

function operationCopy(operation: ImageOperation): { readonly noun: string; readonly disabled: string } {
  return operation === 'generation'
    ? { noun: 'Image generation', disabled: 'Image generation is disabled' }
    : { noun: 'Image edit', disabled: 'Image editing is disabled' }
}

function imageExtension(mediaType: GeneratedImageMediaType): string {
  return mediaType === 'image/jpeg' ? 'jpg' : mediaType.slice('image/'.length)
}

async function requestImages(
  input: GatewayImageRequest,
  fetchImpl: typeof fetch,
  limits: GatewayImageLimits,
  endpoint: '/images/generations' | '/images/edits',
  operation: ImageOperation,
  body: BodyInit,
  headers: HeadersInit,
): Promise<readonly GeneratedImage[]> {
  const maxResponseBytes = limits.maxResponseBytes ?? MAX_IMAGE_RESPONSE_BYTES
  const maxImageBytes = limits.maxImageBytes ?? MAX_IMAGE_BYTES
  const copy = operationCopy(operation)
  const signal = responseSignal(input.timeoutMs, input.signal)
  let response: Response
  try {
    response = await fetchImpl(`${input.baseUrl.replace(/\/+$/u, '')}${endpoint}`, {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: {
        authorization: `Bearer ${input.apiKey}`,
        accept: 'application/json',
        ...Object.fromEntries(new Headers(headers)),
      },
      body,
    })
  } catch (error) {
    requestFailure(error, signal, input.signal, `${copy.noun} request failed`)
  }
  if (response.status === 401) throw new EnterpriseGatewayError('GATEWAY_AUTH', 'Model-gateway key was rejected')
  if (response.status === 403) throw new EnterpriseGatewayError('DISABLED', copy.disabled)
  if (response.status >= 400 && response.status < 500) {
    throw new EnterpriseGatewayError(
      'MEDIA_REJECTED',
      `${copy.noun} request was rejected with HTTP ${String(response.status)}`,
    )
  }
  if (!response.ok) {
    throw new EnterpriseGatewayError('MEDIA_UNAVAILABLE', `${copy.noun} returned HTTP ${String(response.status)}`)
  }
  let bytes: Uint8Array
  try {
    bytes = await readBoundedImageBytes(response, maxResponseBytes)
  } catch (error) {
    if (error instanceof EnterpriseGatewayError) throw error
    requestFailure(error, signal, input.signal, `${copy.noun} response failed`)
  }
  let decoded: unknown
  try {
    decoded = JSON.parse(new TextDecoder().decode(bytes))
  } catch (error) {
    throw new EnterpriseGatewayError('MEDIA_RESPONSE_INVALID', `${copy.noun} response was not JSON`, { cause: error })
  }
  const parsed = imageResponse.safeParse(decoded)
  if (!parsed.success) {
    throw new EnterpriseGatewayError(
      'MEDIA_RESPONSE_INVALID',
      `${copy.noun} response did not contain valid image data`,
      { cause: parsed.error },
    )
  }
  const images: GeneratedImage[] = []
  for (const item of parsed.data.data) {
    const data = item.b64_json === undefined
      ? await downloadImage(item.url as string, signal, input.signal, fetchImpl, maxImageBytes)
      : base64Bytes(item.b64_json)
    if (data.byteLength > maxImageBytes) {
      throw new EnterpriseGatewayError('MEDIA_RESPONSE_INVALID', 'Generated image exceeded the safety size limit')
    }
    images.push({
      data,
      mediaType: imageMediaType(data),
      ...(item.revised_prompt === undefined ? {} : { revisedPrompt: item.revised_prompt }),
    })
  }
  return images
}

/**
 * Request one OpenAI-compatible image generation and validate every returned image.
 * @param input - selected gateway model, credential, prompt, optional provider-specific size, and deadline.
 * @param fetchImpl - HTTP transport used for generation and result URLs.
 * @param limits - optional byte ceilings supplied by focused tests.
 * @returns generated image bytes in provider order.
 */
export async function fetchGatewayImages(
  input: GatewayImageRequest,
  fetchImpl: typeof fetch = fetch,
  limits: GatewayImageLimits = {},
): Promise<readonly GeneratedImage[]> {
  return requestImages(
    input,
    fetchImpl,
    limits,
    '/images/generations',
    'generation',
    JSON.stringify({
      model: input.model,
      prompt: input.prompt,
      ...(input.size === undefined ? {} : { size: input.size }),
    }),
    { 'content-type': 'application/json' },
  )
}

/**
 * Request one OpenAI-compatible image edit with one or more source images.
 * @param input - selected model, credential, edit prompt, source image bytes, optional size, and deadline.
 * @param fetchImpl - HTTP transport used for editing and result URLs.
 * @param limits - optional byte ceilings supplied by focused tests.
 * @returns edited image bytes in provider order.
 */
export async function fetchGatewayImageEdits(
  input: GatewayImageEditRequest,
  fetchImpl: typeof fetch = fetch,
  limits: GatewayImageLimits = {},
): Promise<readonly GeneratedImage[]> {
  if (input.images.length === 0 || input.images.length > MAX_IMAGES) {
    throw new EnterpriseGatewayError('MEDIA_REJECTED', 'Image edit requires between 1 and 16 source images')
  }
  const form = new FormData()
  form.set('model', input.model)
  form.set('prompt', input.prompt)
  if (input.size !== undefined) form.set('size', input.size)
  input.images.forEach((image, index) => {
    const filename = image.name ?? `source-image-${String(index + 1)}.${imageExtension(image.mediaType)}`
    const bytes = new ArrayBuffer(image.data.byteLength)
    new Uint8Array(bytes).set(image.data)
    form.append('image', new Blob([bytes], { type: image.mediaType }), filename)
  })
  return requestImages(input, fetchImpl, limits, '/images/edits', 'edit', form, {})
}
