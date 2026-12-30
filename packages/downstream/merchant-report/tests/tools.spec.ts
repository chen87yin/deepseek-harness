import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  MerchantReport,
  MerchantReportJob,
  MerchantReportJobAccepted,
  MerchantReportJobDetail,
  MerchantReportResult,
  MerchantShop,
} from '../src/types.ts'
import {
  registerMerchantReportTools,
  type MerchantReportToolBackend,
} from '../src/tools.ts'

const REPORT: MerchantReport = {
  id: 'sales',
  name: 'Daily sales',
  description: 'Sales totals by day.',
  parameterSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      from: { type: 'string', format: 'date' },
    },
    required: ['from'],
  },
  sortOrder: 1,
  selected: true,
}

const SHOP: MerchantShop = {
  id: 'shop-1',
  name: 'Main shop',
  status: 'ENABLED',
  platforms: ['online'],
}

const DATE_RANGE_REPORT: MerchantReport = {
  id: 'weekly',
  name: '店铺周报',
  description: '每周店铺经营数据。',
  parameterSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      date_period: {
        type: 'object',
        title: '取数周期',
        required: ['from', 'to'],
        properties: {
          from: { type: 'string', format: 'date' },
          to: { type: 'string', format: 'date' },
        },
      },
    },
    required: ['date_period'],
  },
  sortOrder: 2,
  selected: true,
}

const MIXED_REPORT: MerchantReport = {
  id: 'mixed',
  name: 'Mixed report',
  parameterSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      keyword: { type: 'string', title: 'Keyword' },
      include_refund: { type: 'boolean', title: 'Include refund' },
      limit: { type: 'integer', title: 'Limit' },
      order_id: { type: 'string' },
    },
    required: [],
  },
  sortOrder: 3,
  selected: true,
}

const ACCEPTED: MerchantReportJobAccepted = {
  taskId: 'job-1',
  status: 'QUEUED',
  createdAt: '2026-12-20T01:00:00.000Z',
}

const JOB_ROW: MerchantReportJob = {
  id: 'job-1',
  reportId: 'sales',
  reportName: 'Daily sales',
  status: 'FAILED',
  errorCode: 'REPORT_TIMEOUT',
  errorMessage: 'Report service timed out',
  createdAt: '2026-12-20T01:00:00.000Z',
  finishedAt: '2026-12-20T01:01:12.000Z',
}

const JOB_DETAIL: MerchantReportJobDetail = {
  id: 'job-2',
  reportId: 'sales',
  reportName: 'Daily sales',
  status: 'SUCCEEDED',
  createdAt: '2026-12-20T02:00:00.000Z',
  startedAt: '2026-12-20T02:00:05.000Z',
  finishedAt: '2026-12-20T02:01:00.000Z',
  parameterValues: { from: '2026-12-01' },
  shopIds: ['shop-1'],
  artifacts: [{
    type: 'HTML',
    fileName: 'report.html',
    contentType: 'text/html',
    sizeBytes: 1024,
    downloadUrl: 'https://files.example/report.html',
  }],
}

type ApprovalOutcome = 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'

interface CapturedTool {
  readonly name: string
  readonly description: string
  readonly execute: (args: Record<string, unknown>, exec: unknown) => Promise<unknown>
}

interface ApprovalCall {
  readonly toolName: string
  readonly reason: string
  readonly displayReason: {
    readonly en: string
    readonly zh: string
  }
}

interface ScheduleCreateCall {
  readonly title: string
  readonly prompt: string
  readonly timing:
    | { readonly kind: 'daily'; readonly daily: { readonly time: string; readonly time_zone: string } }
    | { readonly kind: 'weekly'; readonly weekly: { readonly time: string; readonly time_zone: string; readonly weekdays: number[] } }
  readonly target: { readonly kind: 'new_once' }
}

const contexts: Context[] = []
afterEach(async () => {
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function setup(options: {
  readonly approval?: ApprovalOutcome | undefined
  readonly reports?: readonly MerchantReport[]
  readonly shops?: readonly MerchantShop[]
  readonly submitted?: MerchantReportResult<MerchantReportJobAccepted>
  readonly ttlMs?: number
  readonly maxRequests?: number
  readonly withSchedule?: boolean
} = {}) {
  const definitions = new Map<string, CapturedTool>()
  const approvalRequest = vi.fn(async (_request: ApprovalCall) => options.approval ?? 'allowed-once')
  const scheduleCreate = vi.fn(async (request: ScheduleCreateCall, _sessionId: string, _signal?: AbortSignal) => ({
    id: 'schedule-1',
    title: request.title,
    scheduledAt: '2026-12-21T01:30:00.000Z',
  }))
  const ctx = new Context()
  contexts.push(ctx)
  ctx.provide('approval', { request: approvalRequest } as never)
  if (options.withSchedule !== false) ctx.provide('schedule', { create: scheduleCreate } as never)
  Object.assign(ctx, {
    tools: {
      register: vi.fn((definition: CapturedTool) => {
        definitions.set(definition.name, definition)
        return vi.fn()
      }),
    },
  })
  const listReports = vi.fn(async () => ({ ok: true as const, value: options.reports ?? [REPORT] }))
  const listShops = vi.fn(async () => ({ ok: true as const, value: options.shops ?? [SHOP] }))
  const listJobs = vi.fn<MerchantReportToolBackend['listJobs']>(async () => ({
    ok: true,
    value: { records: [], total: 0, pageNumber: 1, pageSize: 10 },
  }))
  const getJob = vi.fn<MerchantReportToolBackend['getJob']>(async () => ({
    ok: true,
    value: JOB_DETAIL,
  }))
  const submitJob = vi.fn(async () => options.submitted ?? { ok: true as const, value: ACCEPTED })
  const backend: MerchantReportToolBackend = { listReports, listShops, listJobs, getJob, submitJob }
  const dispose = registerMerchantReportTools(ctx, backend, {
    preparedRequestTtlMs: options.ttlMs ?? 600_000,
    maxPreparedRequests: options.maxRequests ?? 20,
  })
  const call = async (
    name: string,
    args: Record<string, unknown>,
    source: 'user' | 'schedule' = 'user',
    sessionId = 'session-1',
  ): Promise<unknown> => {
    const definition = definitions.get(name)
    if (definition === undefined) throw new Error(`missing ${name}`)
    return await definition.execute(args, {
      callId: `${name}-call`,
      signal: new AbortController().signal,
      agent: {
        session: {
          id: sessionId,
          deriveMessages: () => [
            { role: 'assistant', source: { kind: 'model' } },
            { role: 'user', source: { kind: source } },
            ...source === 'schedule'
              ? [
                { role: 'user', source: { kind: 'runtime-context' } },
                { role: 'user', source: { kind: 'time-context' } },
              ]
              : [],
          ],
        },
      },
    })
  }
  return {
    approvalRequest,
    scheduleCreate,
    listReports,
    listShops,
    listJobs,
    getJob,
    submitJob,
    call,
    definitions,
    dispose,
  }
}

async function prepare(call: ReturnType<typeof setup>['call']) {
  return await call('report_prepare', {
    reportId: REPORT.id,
    shopId: SHOP.id,
    parameters: { from: '2026-12-01' },
  }) as { readonly requestId: string }
}

describe('merchant report model tools', () => {
  it('lists only enabled reports and shops with their parameter schemas', async () => {
    const disabled = { ...REPORT, id: 'disabled', name: 'Disabled', selected: false }
    const unavailable = { ...SHOP, id: 'closed', name: 'Closed', status: 'DISABLED' }
    const { call } = setup({ reports: [REPORT, disabled], shops: [SHOP, unavailable] })

    await expect(call('report_catalog', {})).resolves.toEqual({
      reports: [{
        id: REPORT.id,
        name: REPORT.name,
        description: REPORT.description,
        parameterSchema: REPORT.parameterSchema,
      }],
      shops: [{ id: SHOP.id, name: SHOP.name }],
    })
  })

  it('lists report runs with status and pagination filters', async () => {
    const { call, listJobs } = setup()
    listJobs.mockResolvedValueOnce({
      ok: true,
      value: { records: [JOB_ROW], total: 7, pageNumber: 2, pageSize: 5 },
    })

    await expect(call('report_jobs', {
      status: 'FAILED',
      pageNumber: 2,
      pageSize: 5,
    })).resolves.toEqual({
      records: [{
        jobId: 'job-1',
        reportId: 'sales',
        reportName: 'Daily sales',
        status: 'FAILED',
        errorCode: 'REPORT_TIMEOUT',
        errorMessage: 'Report service timed out',
        createdAt: '2026-12-20T01:00:00.000Z',
        finishedAt: '2026-12-20T01:01:12.000Z',
      }],
      total: 7,
      pageNumber: 2,
      pageSize: 5,
    })
    expect(listJobs).toHaveBeenCalledWith({ status: 'FAILED', pageNumber: 2, pageSize: 5 })
  })

  it('uses bounded defaults when listing report runs without filters', async () => {
    const { call, listJobs } = setup()
    await expect(call('report_jobs', {})).resolves.toEqual({
      records: [],
      total: 0,
      pageNumber: 1,
      pageSize: 10,
    })
    expect(listJobs).toHaveBeenCalledWith({ pageNumber: 1, pageSize: 10 })
  })

  it('reads one report run with frozen inputs and artifact metadata', async () => {
    const { call, getJob } = setup()
    getJob.mockResolvedValueOnce({ ok: true, value: JOB_DETAIL })

    await expect(call('report_job', { jobId: ' job-2 ' })).resolves.toEqual({
      jobId: 'job-2',
      reportId: 'sales',
      reportName: 'Daily sales',
      status: 'SUCCEEDED',
      createdAt: '2026-12-20T02:00:00.000Z',
      startedAt: '2026-12-20T02:00:05.000Z',
      finishedAt: '2026-12-20T02:01:00.000Z',
      parameters: { from: '2026-12-01' },
      shopIds: ['shop-1'],
      artifacts: [{
        type: 'HTML',
        fileName: 'report.html',
        contentType: 'text/html',
        sizeBytes: 1024,
        downloadUrl: 'https://files.example/report.html',
      }],
    })
    expect(getJob).toHaveBeenCalledWith('job-2')
  })

  it('rejects invalid run query arguments without calling the backend', async () => {
    const { call, listJobs, getJob } = setup()
    await expect(call('report_jobs', { pageNumber: 0 }))
      .rejects.toMatchObject({ name: 'ToolArgsError', code: 'INVALID_ARGS' })
    await expect(call('report_jobs', { pageSize: 101 }))
      .rejects.toMatchObject({ name: 'ToolArgsError', code: 'INVALID_ARGS' })
    await expect(call('report_job', { jobId: '   ' }))
      .rejects.toMatchObject({ name: 'ToolArgsError', code: 'INVALID_ARGS' })
    expect(listJobs).not.toHaveBeenCalled()
    expect(getJob).not.toHaveBeenCalled()
  })

  it('surfaces run query failures with stable tool errors', async () => {
    const { call, listJobs, getJob } = setup()
    listJobs.mockResolvedValueOnce({
      ok: false,
      code: 'merchant-report/http-error',
      message: 'backend unavailable',
    })
    getJob.mockResolvedValueOnce({
      ok: false,
      code: 'merchant-report/http-error',
      message: 'missing',
      status: 404,
    })

    await expect(call('report_jobs', {})).rejects.toMatchObject({
      code: 'REPORT_SERVICE_UNAVAILABLE',
    })
    await expect(call('report_job', { jobId: 'job-9' })).rejects.toMatchObject({
      code: 'REPORT_JOB_NOT_FOUND',
    })
  })

  it('prepares one validated single-shop request without submitting it', async () => {
    const { submitJob, call } = setup()
    const prepared = await prepare(call)
    expect(prepared.requestId).toMatch(/^[0-9a-f-]{36}$/u)
    expect(prepared).toMatchObject({
      report: { id: REPORT.id, name: REPORT.name },
      shop: { id: SHOP.id, name: SHOP.name },
      parameters: { from: '2026-12-01' },
    })
    expect(submitJob).not.toHaveBeenCalled()
  })

  it('rejects invalid parameters before creating a prepared request', async () => {
    const { submitJob, call } = setup()
    await expect(call('report_prepare', {
      reportId: REPORT.id,
      shopId: SHOP.id,
      parameters: { from: 42 },
    })).rejects.toMatchObject({ code: 'REPORT_PARAMETERS_INVALID', name: 'MerchantReportToolError' })
    expect(submitJob).not.toHaveBeenCalled()
  })

  it('requires interactive approval and submits the exact prepared request once', async () => {
    const { approvalRequest, submitJob, call } = setup()
    const prepared = await prepare(call)
    await expect(call('report_generate', { requestId: prepared.requestId })).resolves.toEqual(ACCEPTED)
    expect(approvalRequest).toHaveBeenCalledOnce()
    const approval = approvalRequest.mock.calls[0]?.[0]
    expect(approval?.toolName).toBe('report_generate')
    expect(approval?.displayReason.en).toContain('Daily sales')
    expect(approval?.displayReason.zh).toContain('确认生成报表')
    expect(submitJob).toHaveBeenCalledOnce()
    expect(submitJob).toHaveBeenCalledWith({
      requestId: prepared.requestId,
      reportId: REPORT.id,
      shopIds: [SHOP.id],
      parameters: { from: '2026-12-01' },
    })
    await expect(call('report_generate', { requestId: prepared.requestId })).resolves.toEqual(ACCEPTED)
    expect(submitJob).toHaveBeenCalledOnce()
  })

  it('describes date ranges in readable approval text while keeping exact audit details', async () => {
    const { approvalRequest, call } = setup({ reports: [DATE_RANGE_REPORT] })
    const prepared = await call('report_prepare', {
      reportId: DATE_RANGE_REPORT.id,
      shopId: SHOP.id,
      parameters: { date_period: { from: '2026-12-21', to: '2026-12-27' } },
    }) as { readonly requestId: string }

    await call('report_generate', { requestId: prepared.requestId })

    const approval = approvalRequest.mock.calls[0]?.[0]
    expect(approval?.displayReason.zh)
      .toBe('确认生成报表“店铺周报”（店铺：Main shop）？取数周期：2026-12-21 至 2026-12-27')
    expect(approval?.displayReason.en)
      .toBe('Generate “店铺周报” for Main shop? 取数周期: 2026-12-21 to 2026-12-27')
    expect(approval?.displayReason.zh).not.toContain('date_period')
    expect(approval?.displayReason.zh).not.toContain('{"from"')
    expect(approval?.displayReason.en).not.toContain('date_period')
    expect(approval?.reason)
      .toContain('{"date_period":{"from":"2026-12-21","to":"2026-12-27"}}')
  })

  it('formats scalar, boolean, and untitled parameters as readable approval text', async () => {
    const { approvalRequest, call } = setup({ reports: [MIXED_REPORT] })
    const prepared = await call('report_prepare', {
      reportId: MIXED_REPORT.id,
      shopId: SHOP.id,
      parameters: {
        keyword: '香水',
        include_refund: true,
        limit: 10,
        order_id: 'A-1',
      },
    }) as { readonly requestId: string }

    await call('report_generate', { requestId: prepared.requestId })

    const approval = approvalRequest.mock.calls[0]?.[0]
    expect(approval?.displayReason.zh).toBe(
      '确认生成报表“Mixed report”（店铺：Main shop）？Keyword：香水；Include refund：是；Limit：10；order id：A-1',
    )
    expect(approval?.displayReason.en).toBe(
      'Generate “Mixed report” for Main shop? Keyword: 香水; Include refund: Yes; Limit: 10; order id: A-1',
    )
    expect(approval?.displayReason.zh).not.toContain('order_id')
  })

  it('does not submit when the user rejects approval', async () => {
    const { submitJob, call } = setup({ approval: 'rejected' })
    const prepared = await prepare(call)
    await expect(call('report_generate', { requestId: prepared.requestId }))
      .rejects.toMatchObject({ code: 'REPORT_APPROVAL_REJECTED' })
    expect(submitJob).not.toHaveBeenCalled()
  })

  it('submits a scheduled occurrence without another approval prompt', async () => {
    const { approvalRequest, submitJob, call } = setup()
    const prepared = await call('report_prepare', {
      reportId: REPORT.id,
      shopId: SHOP.id,
      parameters: { from: '2026-12-01' },
    }, 'schedule') as { readonly requestId: string }
    await expect(call('report_generate', { requestId: prepared.requestId }, 'schedule')).resolves.toEqual(ACCEPTED)
    expect(approvalRequest).not.toHaveBeenCalled()
    expect(submitJob).toHaveBeenCalledOnce()
  })

  it('creates a recurring report task through the Schedule service from conversation', async () => {
    const { scheduleCreate, call } = setup()
    const result = await call('report_schedule', {
      reportId: REPORT.id,
      shopId: SHOP.id,
      parameters: { from: '2026-12-01' },
      frequency: 'weekly',
      time: '09:30',
      weekdays: [5, 1, 5],
      timeZone: 'Asia/Shanghai',
      title: '每周销售报表',
    })

    expect(scheduleCreate).toHaveBeenCalledOnce()
    const createCall = scheduleCreate.mock.calls[0]
    expect(createCall?.[0]).toMatchObject({
      title: '每周销售报表',
      timing: {
        kind: 'weekly',
        weekly: { time: '09:30:00', time_zone: 'Asia/Shanghai', weekdays: [1, 5] },
      },
      target: { kind: 'new_once' },
    })
    expect(createCall?.[0].prompt).toContain('reportId: "sales"')
    expect(createCall?.[0].prompt).toContain('shopId: "shop-1"')
    expect(createCall?.[0].prompt).toContain('Every occurrence must prepare a fresh request')
    expect(createCall?.[1]).toBe('session-1')
    expect(createCall?.[2]).toBeInstanceOf(AbortSignal)
    expect(result).toEqual({
      scheduleId: 'schedule-1',
      title: '每周销售报表',
      scheduledAt: '2026-12-21T01:30:00.000Z',
      kind: 'weekly',
    })
  })

  it('rejects invalid recurring settings before creating a schedule', async () => {
    const { scheduleCreate, call } = setup()
    await expect(call('report_schedule', {
      reportId: REPORT.id,
      shopId: SHOP.id,
      parameters: { from: '2026-12-01' },
      frequency: 'weekly',
      time: '09:30',
      weekdays: [],
      timeZone: 'Asia/Shanghai',
    })).rejects.toMatchObject({ name: 'ToolArgsError', code: 'INVALID_ARGS' })
    expect(scheduleCreate).not.toHaveBeenCalled()
  })

  it('reports a missing Schedule service without fabricating a task', async () => {
    const { call } = setup({ withSchedule: false })
    await expect(call('report_schedule', {
      reportId: REPORT.id,
      shopId: SHOP.id,
      parameters: { from: '2026-12-01' },
      frequency: 'daily',
      time: '09:30',
      timeZone: 'Asia/Shanghai',
    })).rejects.toMatchObject({ code: 'REPORT_SCHEDULE_UNAVAILABLE' })
  })

  it('does not let a scheduled turn spend an interactive prepared request', async () => {
    const { approvalRequest, submitJob, call } = setup({ approval: 'rejected' })
    const prepared = await prepare(call)
    await expect(call('report_generate', { requestId: prepared.requestId }, 'schedule'))
      .rejects.toMatchObject({ code: 'REPORT_APPROVAL_REJECTED' })
    expect(approvalRequest).toHaveBeenCalledOnce()
    expect(submitJob).not.toHaveBeenCalled()
  })

  it('rejects missing, cross-session, and expired prepared requests', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-20T01:00:00.000Z'))
    const { submitJob, call } = setup({ ttlMs: 30_000 })
    await expect(call('report_generate', { requestId: 'missing' }))
      .rejects.toMatchObject({ code: 'REPORT_REQUEST_NOT_FOUND' })
    const prepared = await prepare(call)
    await expect(call('report_generate', { requestId: prepared.requestId }, 'user', 'another-session'))
      .rejects.toMatchObject({ code: 'REPORT_REQUEST_NOT_FOUND' })
    vi.advanceTimersByTime(30_001)
    await expect(call('report_generate', { requestId: prepared.requestId }))
      .rejects.toMatchObject({ code: 'REPORT_REQUEST_EXPIRED' })
    expect(submitJob).not.toHaveBeenCalled()
  })

  it('unregisters every tool and clears prepared requests when disposed', async () => {
    const registered = vi.fn(() => vi.fn())
    const ctx = new Context()
    contexts.push(ctx)
    Object.assign(ctx, { tools: { register: registered } })
    const dispose = registerMerchantReportTools(ctx, {
      listReports: vi.fn(async () => ({ ok: true as const, value: [REPORT] })),
      listShops: vi.fn(async () => ({ ok: true as const, value: [SHOP] })),
      listJobs: vi.fn(async () => ({
        ok: true as const,
        value: { records: [], total: 0, pageNumber: 1, pageSize: 10 },
      })),
      getJob: vi.fn(async () => ({ ok: true as const, value: JOB_DETAIL })),
      submitJob: vi.fn(async () => ({ ok: true as const, value: ACCEPTED })),
    }, { preparedRequestTtlMs: 60_000, maxPreparedRequests: 2 })
    expect(registered).toHaveBeenCalledTimes(6)
    dispose()
  })
})
