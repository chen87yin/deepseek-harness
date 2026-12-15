/** OpenAI-compatible asynchronous video generation over one enterprise gateway credential. */
import { z } from 'zod'
import { EnterpriseGatewayError } from './protocol.ts'

const MAX_VIDEO_JSON_BYTES = 1024 * 1024
const MAX_VIDEO_BYTES = 128 * 1024 * 1024

/** Video formats accepted from generated-content responses. */
export type GeneratedVideoMediaType = 'video/mp4' | 'video/webm'

/** One completed generated video returned by the enterprise gateway. */
export interface GeneratedVideo {
  readonly data: Uint8Array
  readonly mediaType: GeneratedVideoMediaType
  readonly taskId: string
}

/** One asynchronous video-generation request after catalog model selection. */
export interface GatewayVideoRequest {
  readonly baseUrl: string
  readonly apiKey: string
  readonly model: string
  readonly prompt: string
  readonly size?: string
  readonly seconds?: number
  readonly timeoutMs: number
  readonly pollIntervalMs: number
  readonly signal?: AbortSignal
}

/** Internal byte ceilings overridden by focused tests. */
export interface GatewayVideoLimits {
  readonly maxJsonBytes?: number
  readonly maxVideoBytes?: number
}

const lifecycle = z.looseObject({
  id: z.string().min(1).optional(),
  task_id: z.string().min(1).optional(),
  status: z.string().min(1),
  progress: z.number().optional(),
}).superRefine((value, context) => {
  if (value.id === undefined && value.task_id === undefined) {
    context.addIssue({ code: 'custom', path: ['id'], message: 'video response must carry id or task_id' })
  }
})

function responseSignal(timeoutMs: number, caller?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs)
  return caller === undefined ? timeout : AbortSignal.any([caller, timeout])
}

function requestFailure(
  error: unknown,
  signal: AbortSignal,
  caller: AbortSignal | undefined,
  message: string,
): never {
  if (caller?.aborted === true) caller.throwIfAborted()
  if (signal.aborted) {
    throw new EnterpriseGatewayError('MEDIA_TIMEOUT', 'Video generation timed out', { cause: error })
  }
  throw new EnterpriseGatewayError('MEDIA_UNAVAILABLE', message, { cause: error })
}

async function bodyBytes(response: Response, maximum: number, label: string): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maximum) {
    throw new EnterpriseGatewayError('MEDIA_RESPONSE_INVALID', `${label} exceeded the safety size limit`)
  }
  if (response.body === null) {
    throw new EnterpriseGatewayError('MEDIA_RESPONSE_INVALID', `${label} had no body`)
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
        throw new EnterpriseGatewayError('MEDIA_RESPONSE_INVALID', `${label} exceeded the safety size limit`)
      }
      chunks.push(value)
    }
  } catch (error) {
    if (error instanceof EnterpriseGatewayError) throw error
    await reader.cancel().catch((_cancelFailed: unknown) => {
      // The original response-stream failure remains the actionable error.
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

async function json(response: Response, maximum: number, label: string): Promise<unknown> {
  let bytes: Uint8Array
  try {
    bytes = await bodyBytes(response, maximum, label)
  } catch (error) {
    if (error instanceof EnterpriseGatewayError) throw error
    throw new EnterpriseGatewayError('MEDIA_RESPONSE_INVALID', `${label} could not be read`, { cause: error })
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch (error) {
    throw new EnterpriseGatewayError('MEDIA_RESPONSE_INVALID', `${label} was not JSON`, { cause: error })
  }
}

function parsedLifecycle(value: unknown): z.infer<typeof lifecycle> {
  const result = lifecycle.safeParse(value)
  if (!result.success) {
    throw new EnterpriseGatewayError(
      'MEDIA_RESPONSE_INVALID',
      'Video generation response did not contain a valid task state',
      { cause: result.error },
    )
  }
  return result.data
}

function taskId(state: z.infer<typeof lifecycle>): string {
  return state.id ?? state.task_id as string
}

function wait(delayMs: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signalReason(signal))
      return
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, delayMs)
    const abort = (): void => {
      clearTimeout(timer)
      reject(signalReason(signal))
    }
    signal.addEventListener('abort', abort, { once: true })
  })
}

function signalReason(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) return signal.reason
  const error = /* plain-error: Cancellation protocol requires Error named AbortError. */ new Error('Video generation was cancelled', { cause: signal.reason })
  error.name = 'AbortError'
  return error
}

function videoMediaType(bytes: Uint8Array): GeneratedVideoMediaType {
  if (bytes.length >= 12
    && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    return 'video/mp4'
  }
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return 'video/webm'
  }
  throw new EnterpriseGatewayError('MEDIA_RESPONSE_INVALID', 'Video response used an unsupported video format')
}

function httpFailure(status: number, operation: 'create' | 'poll' | 'content'): EnterpriseGatewayError {
  if (status === 401) return new EnterpriseGatewayError('GATEWAY_AUTH', 'Model-gateway key was rejected')
  if (status === 403) return new EnterpriseGatewayError('DISABLED', 'Video generation is disabled')
  if (status >= 400 && status < 500) {
    if (operation === 'create') {
      return new EnterpriseGatewayError('MEDIA_REJECTED', `Video generation request was rejected with HTTP ${String(status)}`)
    }
    return new EnterpriseGatewayError('MEDIA_UNAVAILABLE', `Video generation returned HTTP ${String(status)}`)
  }
  return new EnterpriseGatewayError('MEDIA_UNAVAILABLE', `Video generation returned HTTP ${String(status)}`)
}

async function request(
  url: string,
  init: RequestInit,
  signal: AbortSignal,
  caller: AbortSignal | undefined,
  operation: 'create' | 'poll' | 'content',
  fetchImpl: typeof fetch,
): Promise<Response> {
  let response: Response
  try {
    response = await fetchImpl(url, { ...init, redirect: 'error', signal })
  } catch (error) {
    requestFailure(error, signal, caller, 'Video generation request failed')
  }
  if (!response.ok) throw httpFailure(response.status, operation)
  return response
}

/**
 * Submit, poll, and download one OpenAI-compatible generated video.
 * @param input - selected gateway model, prompt, optional provider controls, deadlines, and caller cancellation.
 * @param fetchImpl - HTTP transport used for every request.
 * @param limits - optional response and video byte ceilings supplied by focused tests.
 * @returns the completed video bytes, detected media type, and public task id.
 * @throws EnterpriseGatewayError for rejected requests, failed tasks, invalid responses, or deadlines.
 */
export async function fetchGatewayVideo(
  input: GatewayVideoRequest,
  fetchImpl: typeof fetch = fetch,
  limits: GatewayVideoLimits = {},
): Promise<GeneratedVideo> {
  const maxJsonBytes = limits.maxJsonBytes ?? MAX_VIDEO_JSON_BYTES
  const maxVideoBytes = limits.maxVideoBytes ?? MAX_VIDEO_BYTES
  const signal = responseSignal(input.timeoutMs, input.signal)
  const headers = {
    authorization: `Bearer ${input.apiKey}`,
    'content-type': 'application/json',
    accept: 'application/json',
  }
  const createdResponse = await request(`${input.baseUrl.replace(/\/+$/u, '')}/videos`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: input.model,
      prompt: input.prompt,
      ...(input.size === undefined ? {} : { size: input.size }),
      ...(input.seconds === undefined ? {} : { seconds: input.seconds }),
    }),
  }, signal, input.signal, 'create', fetchImpl)
  let state = parsedLifecycle(await json(createdResponse, maxJsonBytes, 'Video creation response'))
  const id = taskId(state)
  const base = `${input.baseUrl.replace(/\/+$/u, '')}/videos/${encodeURIComponent(id)}`
  while (state.status === 'queued' || state.status === 'in_progress' || state.status === 'processing') {
    try {
      await wait(Math.min(input.pollIntervalMs, Math.max(0, input.timeoutMs)), signal)
    } catch (error) {
      requestFailure(error, signal, input.signal, 'Video generation polling failed')
    }
    const polled = await request(base, { method: 'GET', headers }, signal, input.signal, 'poll', fetchImpl)
    state = parsedLifecycle(await json(polled, maxJsonBytes, 'Video status response'))
  }
  if (state.status !== 'completed') {
    throw new EnterpriseGatewayError('MEDIA_FAILED', `Video generation ended with status ${state.status}`)
  }
  const content = await request(base + '/content', {
    method: 'GET',
    headers: {
      authorization: `Bearer ${input.apiKey}`,
      accept: 'video/*',
    },
  }, signal, input.signal, 'content', fetchImpl)
  let data: Uint8Array
  try {
    data = await bodyBytes(content, maxVideoBytes, 'Generated video')
  } catch (error) {
    if (error instanceof EnterpriseGatewayError) throw error
    requestFailure(error, signal, input.signal, 'Generated video could not be downloaded')
  }
  return { data, mediaType: videoMediaType(data), taskId: id }
}
