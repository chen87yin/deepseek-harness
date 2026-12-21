import { Context } from '@deepseek-ai/cordis'
import { FsTargetKey, FsVersion, type FsTarget } from '@deepseek-ai/dsh-fs'
import { describe, expect, it, vi } from 'vitest'
import {
  MerchantReportApi,
  type MerchantReportAccess,
  type MerchantReportFetch,
} from '../src/client.ts'
import { MerchantReportService } from '../src/index.ts'
import type { MerchantReportSessionId } from '../src/types.ts'

const baseUrl = 'https://merchant.example/api/v1'
const origin = 'https://merchant.example'

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function access(token = 'access-1'): MerchantReportAccess & {
  renew: ReturnType<typeof vi.fn<MerchantReportAccess['renew']>>
} {
  return {
    resolve: vi.fn(async requestedOrigin =>
      requestedOrigin === origin ? { accessToken: token } : undefined),
    renew: vi.fn(async requestedOrigin =>
      requestedOrigin === origin ? { accessToken: 'access-2' } : undefined),
  }
}

describe('merchant report API client', () => {
  it('downloads artifact bytes from an HTTP artifact URL', async () => {
    const fetcher: MerchantReportFetch = vi.fn(async () =>
      new Response('report body', { status: 200, headers: { 'content-type': 'text/markdown' } }))
    const api = new MerchantReportApi({
      baseUrl,
      requestTimeoutMs: 1000,
      artifactOrigins: ['https://files.example'],
      access: access(),
      fetch: fetcher,
    })

    await expect(api.downloadArtifact('https://files.example/report.md')).resolves.toEqual({
      ok: true,
      value: new TextEncoder().encode('report body'),
    })
  })

  it('rejects an artifact redirect outside the configured origins', async () => {
    const fetcher = vi.fn(async (_input: string, _init?: RequestInit) =>
      new Response(null, { status: 302, headers: { location: 'https://internal.example/secret' } }))
    const api = new MerchantReportApi({
      baseUrl,
      requestTimeoutMs: 1000,
      artifactOrigins: ['https://files.example'],
      access: access(),
      fetch: fetcher,
    })

    await expect(api.downloadArtifact('https://files.example/report.md')).resolves.toMatchObject({
      ok: false,
      code: 'merchant-report/artifact-download',
    })
    expect(fetcher).toHaveBeenCalledOnce()
    expect(fetcher.mock.calls[0]?.[1]?.redirect).toBe('manual')
  })

  it('rejects an artifact larger than the configured byte limit', async () => {
    const api = new MerchantReportApi({
      baseUrl,
      requestTimeoutMs: 1000,
      maxArtifactBytes: 5,
      access: access(),
      fetch: async () => new Response('123456', { status: 200 }),
    })

    await expect(api.downloadArtifact(`${origin}/report.md`)).resolves.toMatchObject({
      ok: false,
      code: 'merchant-report/artifact-download',
    })
  })

  it('loads the report catalog with the current enterprise access token', async () => {
    const requests: RequestInit[] = []
    const fetcher: MerchantReportFetch = vi.fn(async (_input: string, init?: RequestInit) => {
      requests.push(init ?? {})
      return jsonResponse(200, {
        code: '00000',
        message: '成功',
        data: [{
          id: '2130129613223895041',
          report_name: '周报',
          description: '生成客户周报',
          parameter_schema: { type: 'object', properties: {} },
          sort_order: 100,
          selected: true,
        }],
      })
    })
    const api = new MerchantReportApi({ baseUrl, requestTimeoutMs: 1000, access: access(), fetch: fetcher })

    await expect(api.listReports()).resolves.toMatchObject({
      ok: true,
      value: [{ id: '2130129613223895041', selected: true }],
    })
    expect(new Headers(requests[0]?.headers).get('authorization')).toBe('Bearer access-1')
  })

  it('uses PUT and DELETE for idempotent report selection', async () => {
    const methods: string[] = []
    const fetcher: MerchantReportFetch = vi.fn(async (_input: string, init?: RequestInit) => {
      methods.push(init?.method ?? 'GET')
      return jsonResponse(200, { code: '00000', message: '成功', data: null })
    })
    const api = new MerchantReportApi({ baseUrl, requestTimeoutMs: 1000, access: access(), fetch: fetcher })

    await expect(api.setReportSelected('report-1', true)).resolves.toEqual({ ok: true, value: null })
    await expect(api.setReportSelected('report-1', false)).resolves.toEqual({ ok: true, value: null })
    expect(methods).toEqual(['PUT', 'DELETE'])
  })

  it('submits the stable idempotency key and mapped request body', async () => {
    let body: unknown
    const fetcher: MerchantReportFetch = vi.fn(async (_input: string, init?: RequestInit) => {
      if (typeof init?.body !== 'string') throw new Error('expected JSON request text')
      body = JSON.parse(init.body)
      return jsonResponse(202, {
        code: '00000',
        message: '成功',
        data: { task_id: 'job-1', status: 'QUEUED', created_at: '2026-12-09T10:00:00Z' },
      })
    })
    const api = new MerchantReportApi({ baseUrl, requestTimeoutMs: 1000, access: access(), fetch: fetcher })
    const request = {
      requestId: 'request-1',
      reportId: 'report-1',
      shopIds: ['shop-1'],
      parameters: { date_period: { from: '2026-12-01', to: '2026-12-07' } },
    } as const

    await expect(api.submitJob(request)).resolves.toEqual({
      ok: true,
      value: { taskId: 'job-1', status: 'QUEUED', createdAt: '2026-12-09T10:00:00Z' },
    })
    await api.submitJob(request)
    expect(body).toEqual(request)
  })

  it('clamps job pagination and forwards the status filter', async () => {
    const urls: string[] = []
    const fetcher: MerchantReportFetch = vi.fn(async (input) => {
      urls.push(String(input))
      return jsonResponse(200, {
        code: '00000',
        message: '成功',
        data: { records: [], total: 0, page_number: 1, page_size: 100 },
      })
    })
    const api = new MerchantReportApi({ baseUrl, requestTimeoutMs: 1000, access: access(), fetch: fetcher })

    await api.listJobs({ status: 'RUNNING', pageNumber: 0, pageSize: 1000 })

    const url = new URL(urls[0]!)
    expect(url.searchParams.get('status')).toBe('RUNNING')
    expect(url.searchParams.get('pageNumber')).toBe('1')
    expect(url.searchParams.get('pageSize')).toBe('100')
  })

  it('loads one job detail by an encoded string ID', async () => {
    const urls: string[] = []
    const fetcher: MerchantReportFetch = vi.fn(async (input) => {
      urls.push(String(input))
      return jsonResponse(200, {
        code: '00000',
        message: '成功',
        data: {
          id: 'job/1',
          report_id: 'report-1',
          report_name: '周报',
          status: 'SUCCEEDED',
          error_code: null,
          error_message: null,
          created_at: '2026-12-09T10:00:00Z',
          finished_at: '2026-12-09T10:01:00Z',
          parameter_values: {},
          shop_ids: ['shop-1'],
          started_at: '2026-12-09T10:00:01Z',
          artifacts: [],
        },
      })
    })
    const api = new MerchantReportApi({ baseUrl, requestTimeoutMs: 1000, access: access(), fetch: fetcher })

    await api.getJob('job/1')
    expect(urls[0]).toBe('https://merchant.example/api/v1/report-jobs/job%2F1')
  })

  it('refreshes once after HTTP 401 and retries with the renewed token', async () => {
    const authorization: Array<string | null> = []
    const tokens = access()
    const fetcher: MerchantReportFetch = vi.fn(async (_input: string, init?: RequestInit) => {
      authorization.push(new Headers(init?.headers).get('authorization'))
      return authorization.length === 1
        ? jsonResponse(401, { code: 'A0301', message: '访问未授权', data: null })
        : jsonResponse(200, { code: '00000', message: '成功', data: [] })
    })
    const api = new MerchantReportApi({ baseUrl, requestTimeoutMs: 1000, access: tokens, fetch: fetcher })

    await expect(api.listReports()).resolves.toEqual({ ok: true, value: [] })
    expect(tokens.renew).toHaveBeenCalledOnce()
    expect(authorization).toEqual(['Bearer access-1', 'Bearer access-2'])
  })

  it('does not loop when the refreshed token is rejected again', async () => {
    const fetcher: MerchantReportFetch = vi.fn(async () =>
      jsonResponse(401, { code: 'A0301', message: '访问未授权', data: null }))
    const tokens = access()
    const api = new MerchantReportApi({ baseUrl, requestTimeoutMs: 1000, access: tokens, fetch: fetcher })

    await expect(api.listReports()).resolves.toEqual({
      ok: false,
      code: 'A0301',
      message: '访问未授权',
      status: 401,
    })
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(tokens.renew).toHaveBeenCalledOnce()
  })

  it('reports unavailable authentication without sending a request', async () => {
    const fetcher = vi.fn<MerchantReportFetch>()
    const api = new MerchantReportApi({
      baseUrl,
      requestTimeoutMs: 1000,
      access: { resolve: async () => undefined, renew: async () => undefined },
      fetch: fetcher,
    })

    await expect(api.listReports()).resolves.toEqual({
      ok: false,
      code: 'merchant-report/auth-unavailable',
      message: '企业账号登录已失效，请重新登录',
    })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('maps a transient token resolution failure to a retryable authentication result', async () => {
    const fetcher = vi.fn<MerchantReportFetch>()
    const api = new MerchantReportApi({
      baseUrl,
      requestTimeoutMs: 1000,
      access: {
        resolve: async () => { throw new Error('temporary OIDC refresh failure') },
        renew: async () => undefined,
      },
      fetch: fetcher,
    })

    await expect(api.listReports()).resolves.toEqual({
      ok: false,
      code: 'merchant-report/auth-refresh',
      message: '企业账号暂时无法刷新，请稍后重试',
    })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('maps a transient token renewal failure after HTTP 401 without reporting a report-network failure', async () => {
    const api = new MerchantReportApi({
      baseUrl,
      requestTimeoutMs: 1000,
      access: {
        resolve: async () => ({ accessToken: 'access-1' }),
        renew: async () => { throw new Error('temporary OIDC refresh failure') },
      },
      fetch: async () => jsonResponse(401, { code: 'A0301', message: '访问未授权', data: null }),
    })

    await expect(api.listReports()).resolves.toEqual({
      ok: false,
      code: 'merchant-report/auth-refresh',
      message: '企业账号暂时无法刷新，请稍后重试',
    })
  })

  it('maps request transport failures to a stable failure', async () => {
    const api = new MerchantReportApi({
      baseUrl,
      requestTimeoutMs: 1000,
      access: access(),
      fetch: async () => { throw new TypeError('network down') },
    })

    await expect(api.listReports()).resolves.toEqual({
      ok: false,
      code: 'merchant-report/network',
      message: '无法连接报表服务，请稍后重试',
    })
  })

  it('aborts a request when its configured timeout expires', async () => {
    let signal: AbortSignal | undefined
    const api = new MerchantReportApi({
      baseUrl,
      requestTimeoutMs: 5,
      access: access(),
      fetch: async (_input, init) => await new Promise<Response>((_resolve, reject) => {
        signal = init?.signal ?? undefined
        signal?.addEventListener('abort', () => { reject(new Error('aborted')) }, { once: true })
      }),
    })

    await expect(api.listReports()).resolves.toEqual({
      ok: false,
      code: 'merchant-report/network',
      message: '无法连接报表服务，请稍后重试',
    })
    expect(signal?.aborted).toBe(true)
  })

  it('rejects an oversized response instead of accepting its payload', async () => {
    const oversized = JSON.stringify({
      code: '00000',
      message: '成功',
      data: [],
    }).padEnd(2 * 1024 * 1024 + 1, ' ')
    const api = new MerchantReportApi({
      baseUrl,
      requestTimeoutMs: 1000,
      access: access(),
      fetch: async () => new Response(oversized, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    })

    await expect(api.listReports()).resolves.toEqual({
      ok: false,
      code: 'merchant-report/protocol',
      message: '报表服务返回了无法识别的数据',
      status: 200,
    })
  })
})

describe('merchant report Host artifact materialization', () => {
  it('downloads into the Session report directory and returns its local path', async () => {
    const root = '/workspace'
    const rootTarget: FsTarget = { targetKey: FsTargetKey('root'), displayPath: root }
    const occupiedTarget: FsTarget = {
      targetKey: FsTargetKey('occupied'),
      displayPath: '.dsh/reports/report.md',
    }
    const artifactTarget: FsTarget = {
      targetKey: FsTargetKey('artifact'),
      displayPath: '.dsh/reports/report-1.md',
    }
    const resolve = vi.fn(async (path: string): Promise<FsTarget> => {
      if (path === root) return rootTarget
      return path.endsWith('report-1.md') ? artifactTarget : occupiedTarget
    })
    const writeBytes = vi.fn(async () => ({ operation: 'create' as const, version: FsVersion('v1') }))
    const fs = {
      resolve,
      contains: vi.fn(() => true),
      stat: vi.fn(async (target: FsTarget) => target === occupiedTarget ? { type: 'file' } : undefined),
      writeBytes,
      processPath: vi.fn((target: FsTarget) => `${root}/${target.displayPath}`),
    }
    const session = { id: 'session-1' }
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url === `${baseUrl}/report-jobs/job-1`) {
        return jsonResponse(200, {
          code: '00000',
          message: '成功',
          data: {
            id: 'job-1',
            report_id: 'report-1',
            report_name: '周报',
            status: 'SUCCEEDED',
            error_code: null,
            error_message: null,
            created_at: '2026-12-09T10:00:00Z',
            finished_at: '2026-12-09T10:01:00Z',
            parameter_values: {},
            shop_ids: ['shop-1'],
            artifacts: [{
              type: 'MARKDOWN',
              file_name: 'report.md',
              content_type: 'text/markdown',
              size_bytes: 11,
              download_url: 'https://files.example/report.md',
            }],
          },
        })
      }
      return new Response('report body', { status: 200, headers: { 'content-type': 'text/markdown' } })
    })
    const ctx = new Context()
    ctx.provide('enterpriseAccount', {
      resolveAccessTokenForOrigin: vi.fn(async () => ({ accessToken: 'token' })),
      renewAccessTokenForOrigin: vi.fn(async () => undefined),
    } as never)
    ctx.provide('tools', { register: vi.fn(() => vi.fn()) } as never)
    ctx.provide('sessions', { get: vi.fn(() => session) } as never)
    ctx.provide('workingDirectory', { get: vi.fn(() => root) } as never)
    const sandboxPolicy = {
      mode: 'workspace-write' as const,
      workspaceRoot: root,
      sessionId: 'session-1',
    }
    ctx.provide('sandboxPolicy', { resolve: vi.fn(() => sandboxPolicy) } as never)
    ctx.provide('fs', fs as never)
    vi.stubGlobal('fetch', fetch)
    const service = new MerchantReportService(ctx, {
      apiBaseUrl: baseUrl,
      requestTimeoutMs: 1000,
      artifactOrigins: ['https://files.example'],
    })

    await expect(service.materializeArtifact({
      sessionId: 'session-1' as MerchantReportSessionId,
      jobId: 'job-1',
      artifactType: 'MARKDOWN',
      fileName: 'report.md',
    })).resolves.toEqual({
      ok: true,
      value: { path: '/workspace/.dsh/reports/report-1.md' },
    })
    expect(writeBytes).toHaveBeenCalledWith(
      artifactTarget,
      new TextEncoder().encode('report body'),
      undefined,
      undefined,
      sandboxPolicy,
    )
    expect(fetch).toHaveBeenCalledWith(`${baseUrl}/report-jobs/job-1`, expect.any(Object))
    expect(fetch).toHaveBeenCalledWith('https://files.example/report.md', expect.any(Object))
  })

  it('rejects a non-HTTP artifact URL returned by the report service without writing a file', async () => {
    const writeBytes = vi.fn()
    const ctx = new Context()
    ctx.provide('enterpriseAccount', {
      resolveAccessTokenForOrigin: vi.fn(async () => ({ accessToken: 'token' })),
      renewAccessTokenForOrigin: vi.fn(async () => undefined),
    } as never)
    ctx.provide('tools', { register: vi.fn(() => vi.fn()) } as never)
    const session = {}
    ctx.provide('sessions', { get: vi.fn(() => session) } as never)
    ctx.provide('workingDirectory', { get: vi.fn(() => '/workspace') } as never)
    ctx.provide('fs', {
      resolve: vi.fn(async () => ({ targetKey: 'artifact', displayPath: '.dsh/reports/report.md' })),
      contains: vi.fn(() => true),
      stat: vi.fn(async () => undefined),
      writeBytes,
      processPath: vi.fn(() => '/workspace/.dsh/reports/report.md'),
    } as never)
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, {
      code: '00000',
      message: '成功',
      data: {
        id: 'job-1',
        report_id: 'report-1',
        report_name: '周报',
        status: 'SUCCEEDED',
        error_code: null,
        error_message: null,
        created_at: '2026-12-09T10:00:00Z',
        finished_at: '2026-12-09T10:01:00Z',
        parameter_values: {},
        shop_ids: ['shop-1'],
        artifacts: [{
          type: 'MARKDOWN',
          file_name: 'report.md',
          content_type: 'text/markdown',
          size_bytes: 11,
          download_url: 'javascript:alert(1)',
        }],
      },
    })))
    const service = new MerchantReportService(ctx, { apiBaseUrl: baseUrl, requestTimeoutMs: 1000 })

    const result = await service.materializeArtifact({
      sessionId: 'session-1' as MerchantReportSessionId,
      jobId: 'job-1',
      artifactType: 'MARKDOWN',
      fileName: 'report.md',
    })

    expect(result.ok).toBe(false)
    expect(writeBytes).not.toHaveBeenCalled()
  })

  it('reports a denied sandbox write with an actionable message', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      if (input === `${baseUrl}/report-jobs/job-1`) {
        return jsonResponse(200, {
          code: '00000',
          message: '成功',
          data: {
            id: 'job-1',
            report_id: 'report-1',
            report_name: '周报',
            status: 'SUCCEEDED',
            error_code: null,
            error_message: null,
            created_at: '2026-12-09T10:00:00Z',
            finished_at: '2026-12-09T10:01:00Z',
            parameter_values: {},
            shop_ids: ['shop-1'],
            artifacts: [{
              type: 'MARKDOWN',
              file_name: 'report.md',
              content_type: 'text/markdown',
              size_bytes: 11,
              download_url: 'https://files.example/report.md',
            }],
          },
        })
      }
      return new Response('report body', { status: 200, headers: { 'content-type': 'text/markdown' } })
    }))
    const session = {}
    const ctx = new Context()
    ctx.provide('enterpriseAccount', {
      resolveAccessTokenForOrigin: vi.fn(async () => ({ accessToken: 'token' })),
      renewAccessTokenForOrigin: vi.fn(async () => undefined),
    } as never)
    ctx.provide('tools', { register: vi.fn(() => vi.fn()) } as never)
    ctx.provide('sessions', { get: vi.fn(() => session) } as never)
    ctx.provide('workingDirectory', { get: vi.fn(() => '/workspace') } as never)
    ctx.provide('sandboxPolicy', {
      resolve: vi.fn(() => ({ mode: 'read-only' as const, workspaceRoot: '/workspace', sessionId: 'session-1' })),
    } as never)
    ctx.provide('fs', {
      resolve: vi.fn(async () => ({ displayPath: '.dsh/reports/report.md' })),
      contains: vi.fn(() => true),
      stat: vi.fn(async () => undefined),
      writeBytes: vi.fn(async () => {
        throw Object.assign(new Error('denied'), { code: 'FS_SANDBOX_DENIED' })
      }),
      processPath: vi.fn(() => '/workspace/.dsh/reports/report.md'),
    } as never)
    const service = new MerchantReportService(ctx, {
      apiBaseUrl: baseUrl,
      artifactOrigins: ['https://files.example'],
    })

    await expect(service.materializeArtifact({
      sessionId: 'session-1' as MerchantReportSessionId,
      jobId: 'job-1',
      artifactType: 'MARKDOWN',
      fileName: 'report.md',
    })).resolves.toEqual({
      ok: false,
      code: 'merchant-report/artifact-materialize',
      message: '当前对话不允许写入报表产物，请切换为可写模式后重试',
    })
  })
})
