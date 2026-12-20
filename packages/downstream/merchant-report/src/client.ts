/** Host-side HTTP client for the merchant report API. */

import {
  acceptedJobSchema,
  jobDetailSchema,
  jobListSchema,
  parseMerchantReportResponse,
  reportListSchema,
  shopListSchema,
  voidSchema,
} from './protocol.ts'
import type {
  MerchantReportJobAccepted,
  MerchantReportJobDetail,
  MerchantReportJobListRequest,
  MerchantReportJobPage,
  MerchantReportResult,
  MerchantReportSubmit,
  MerchantReport,
  MerchantShop,
} from './types.ts'

/** A non-secret access grant resolved for the report API origin. */
export interface MerchantReportToken {
  /** Bearer token for the current request. */
  readonly accessToken: string
}

/** Enterprise account operations needed by the report HTTP client. */
export interface MerchantReportAccess {
  /** Resolve the current token for one exact origin. */
  resolve(origin: string): Promise<MerchantReportToken | undefined>
  /** Renew the token after the API rejects it. */
  renew(origin: string): Promise<MerchantReportToken | undefined>
}

/** Fetch implementation accepted by the report client. */
export type MerchantReportFetch = (input: string, init?: RequestInit) => Promise<Response>

/** Configuration for the report HTTP client. */
export interface MerchantReportApiOptions {
  /** Report API base, normally ending in `/api/v1`. */
  readonly baseUrl: string
  /** Per-request timeout in milliseconds. */
  readonly requestTimeoutMs: number
  /** Enterprise account token operations. */
  readonly access: MerchantReportAccess
  /** Extra origins allowed for artifact downloads; the report API origin is always allowed. */
  readonly artifactOrigins?: readonly string[]
  /** Maximum artifact body size accepted from a download response. */
  readonly maxArtifactBytes?: number
  /** Fetch override for tests or alternate runtimes. */
  readonly fetch?: MerchantReportFetch
}

interface RequestOutcome {
  readonly status: number
  readonly payload: unknown
}

const MAXIMUM_RESPONSE_BYTES = 2 * 1024 * 1024
const DEFAULT_MAX_ARTIFACT_BYTES = 52_428_800
const MAX_ARTIFACT_REDIRECTS = 5
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

/** Stateless merchant report HTTP operations with one-request token refresh. */
export class MerchantReportApi {
  private readonly baseUrl: string
  private readonly origin: string
  private readonly artifactOrigins: ReadonlySet<string>
  private readonly maxArtifactBytes: number
  private readonly access: MerchantReportAccess
  private readonly fetcher: MerchantReportFetch

  /** @param options - report endpoint, timeout, and enterprise token operations. */
  constructor(private readonly options: MerchantReportApiOptions) {
    const base = new URL(options.baseUrl)
    if (base.protocol !== 'http:' && base.protocol !== 'https:') {
      throw /* plain-error: Invalid deployment configuration fails package construction. */ new TypeError('merchant-report: apiBaseUrl must use HTTP or HTTPS')
    }
    this.baseUrl = base.href.endsWith('/') ? base.href : `${base.href}/`
    this.origin = base.origin
    this.artifactOrigins = new Set([
      base.origin,
      ...(options.artifactOrigins ?? []).map(configuredOrigin),
    ])
    this.maxArtifactBytes = options.maxArtifactBytes ?? DEFAULT_MAX_ARTIFACT_BYTES
    this.access = options.access
    this.fetcher = options.fetch ?? (async (input, init) => await fetch(input, init))
  }

  /**
   * Load all enabled report samples and tenant selection state.
   * @returns the validated report catalog or a typed failure.
   */
  async listReports(): Promise<MerchantReportResult<readonly MerchantReport[]>> {
    return await this.request('report-tasks', { method: 'GET' }, reportListSchema)
  }

  /**
   * Select or unselect one report for the tenant.
   * @param id - report identity.
   * @param selected - whether the report is enabled for the tenant.
   * @returns the accepted selection represented by `null`, or a typed failure.
   */
  async setReportSelected(id: string, selected: boolean): Promise<MerchantReportResult<null>> {
    return await this.request(`report-tasks/${encodeURIComponent(id)}/selection`, {
      method: selected ? 'PUT' : 'DELETE',
    }, voidSchema)
  }

  /**
   * Load the current tenant's enabled shops.
   * @returns the validated shop catalog or a typed failure.
   */
  async listShops(): Promise<MerchantReportResult<readonly MerchantShop[]>> {
    return await this.request('shops', { method: 'GET' }, shopListSchema)
  }

  /**
   * Submit one immediate report job.
   * @param request - stable report, shop, parameter, and idempotency values.
   * @returns the accepted job identity and initial state, or a typed failure.
   */
  async submitJob(request: MerchantReportSubmit): Promise<MerchantReportResult<MerchantReportJobAccepted>> {
    return await this.request('report-jobs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }, acceptedJobSchema)
  }

  /**
   * Load one page of report jobs.
   * @param request - optional status and page bounds.
   * @returns the validated job page or a typed failure.
   */
  async listJobs(request: MerchantReportJobListRequest = {}): Promise<MerchantReportResult<MerchantReportJobPage>> {
    const query = new URLSearchParams()
    if (request.status !== undefined) query.set('status', request.status)
    query.set('pageNumber', String(pageNumber(request.pageNumber)))
    query.set('pageSize', String(pageSize(request.pageSize)))
    return await this.request(`report-jobs?${query.toString()}`, { method: 'GET' }, jobListSchema)
  }

  /**
   * Load one report job with frozen parameters and available artifacts.
   * @param id - report job identity.
   * @returns the validated job detail or a typed failure.
   */
  async getJob(id: string): Promise<MerchantReportResult<MerchantReportJobDetail>> {
    return await this.request(`report-jobs/${encodeURIComponent(id)}`, { method: 'GET' }, jobDetailSchema)
  }

  /**
   * Download one artifact's bytes from its direct HTTP(S) URL.
   * @param value - direct artifact URL returned by the report service.
   * @returns exact file bytes or a typed failure.
   */
  async downloadArtifact(value: string): Promise<MerchantReportResult<Uint8Array>> {
    let url: URL
    try {
      url = new URL(value)
    } catch {
      return artifactDownloadFailure('报表产物地址无效')
    }
    if (!httpUrl(url) || !this.artifactOrigins.has(url.origin)) {
      return artifactDownloadFailure('报表产物地址无效')
    }
    let current = url
    let response: Response | undefined
    for (let redirect = 0; response === undefined; redirect++) {
      try {
        response = await this.fetcher(current.href, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(this.options.requestTimeoutMs),
        })
      } catch {
        return artifactDownloadFailure('无法下载报表产物，请稍后重试')
      }
      if (!REDIRECT_STATUSES.has(response.status)) break
      await cancelBody(response)
      const location = response.headers.get('location')
      if (location === null || redirect >= MAX_ARTIFACT_REDIRECTS) {
        return artifactDownloadFailure('报表产物重定向次数过多')
      }
      let next: URL
      try {
        next = new URL(location, current)
      } catch {
        return artifactDownloadFailure('报表产物地址无效')
      }
      if (!httpUrl(next) || !this.artifactOrigins.has(next.origin)) {
        return artifactDownloadFailure('报表产物地址不在允许的来源中')
      }
      current = next
      response = undefined
    }
    if (response === undefined) return artifactDownloadFailure('无法下载报表产物，请稍后重试')
    if (!response.ok) return artifactDownloadFailure('无法下载报表产物，请稍后重试', response.status)
    try {
      const bytes = await boundedBytes(response, this.maxArtifactBytes)
      if (bytes === undefined) return artifactDownloadFailure('报表产物超过允许的大小')
      return { ok: true, value: bytes }
    } catch {
      return artifactDownloadFailure('无法读取报表产物', response.status)
    }
  }

  private async request<T>(
    path: string,
    init: RequestInit,
    schema: Parameters<typeof parseMerchantReportResponse<T>>[2],
  ): Promise<MerchantReportResult<T>> {
    let grant: MerchantReportToken | undefined
    try {
      grant = await this.access.resolve(this.origin)
    } catch (_error: unknown) {
      return authRefreshFailed()
    }
    if (grant === undefined) return authUnavailable()

    let outcome: RequestOutcome
    try {
      outcome = await this.perform(path, init, grant.accessToken)
    } catch (_error: unknown) {
      return networkFailure()
    }
    if (outcome.status === 401) {
      let renewed: MerchantReportToken | undefined
      try {
        renewed = await this.access.renew(this.origin)
      } catch (_error: unknown) {
        return authRefreshFailed()
      }
      if (renewed === undefined) return authUnavailable()
      try {
        outcome = await this.perform(path, init, renewed.accessToken)
      } catch (_error: unknown) {
        return networkFailure()
      }
    }
    return parseMerchantReportResponse(outcome.status, outcome.payload, schema)
  }

  private async perform(path: string, init: RequestInit, token: string): Promise<RequestOutcome> {
    const headers = new Headers(init.headers)
    headers.set('accept', 'application/json')
    headers.set('authorization', `Bearer ${token}`)
    const response = await this.fetcher(new URL(path, this.baseUrl).href, {
      ...init,
      headers,
      signal: AbortSignal.timeout(this.options.requestTimeoutMs),
    })
    const payload = await boundedJson(response)
    return { status: response.status, payload }
  }
}

async function boundedJson(response: Response): Promise<unknown> {
  const bytes = await boundedBytes(response, MAXIMUM_RESPONSE_BYTES)
  if (bytes === undefined || bytes.byteLength === 0) return undefined
  try {
    return JSON.parse(new TextDecoder().decode(bytes).replace(/^\uFEFF/u, ''))
  } catch (_error: unknown) {
    return undefined
  }
}

async function boundedBytes(response: Response, maxBytes: number): Promise<Uint8Array | undefined> {
  const declaredLength = response.headers.get('content-length')
  if (declaredLength !== null && Number(declaredLength) > maxBytes) {
    await cancelBody(response)
    return undefined
  }
  const body = response.body
  if (body === null) return new Uint8Array()
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBytes) {
        await reader.cancel().catch((_cancelError: unknown) => {
          // Rejecting the bounded payload does not depend on stream cancellation succeeding.
        })
        return undefined
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

async function cancelBody(response: Response): Promise<void> {
  await response.body?.cancel().catch((_cancelError: unknown) => {
    // The content-length check alone rejects the payload.
  })
}

function pageNumber(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 1
  return Math.max(1, Math.trunc(value))
}

function pageSize(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 20
  return Math.min(100, Math.max(1, Math.trunc(value)))
}

function configuredOrigin(value: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw /* plain-error: Invalid deployment configuration fails package construction. */ new TypeError('merchant-report: artifactOrigins entries must be absolute URLs')
  }
  if (!httpUrl(url)) {
    throw /* plain-error: Invalid deployment configuration fails package construction. */ new TypeError('merchant-report: artifactOrigins entries must use HTTP or HTTPS')
  }
  return url.origin
}

function httpUrl(url: URL): boolean {
  return url.protocol === 'http:' || url.protocol === 'https:'
}

function authUnavailable(): MerchantReportResult<never> {
  return {
    ok: false,
    code: 'merchant-report/auth-unavailable',
    message: '企业账号登录已失效，请重新登录',
  }
}

function authRefreshFailed(): MerchantReportResult<never> {
  return {
    ok: false,
    code: 'merchant-report/auth-refresh',
    message: '企业账号暂时无法刷新，请稍后重试',
  }
}

function networkFailure(): MerchantReportResult<never> {
  return {
    ok: false,
    code: 'merchant-report/network',
    message: '无法连接报表服务，请稍后重试',
  }
}

function artifactDownloadFailure(message: string, status?: number): MerchantReportResult<never> {
  return {
    ok: false,
    code: 'merchant-report/artifact-download',
    message,
    ...(status === undefined ? {} : { status }),
  }
}
