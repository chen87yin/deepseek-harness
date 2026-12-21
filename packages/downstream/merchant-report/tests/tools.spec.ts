import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  MerchantReport,
  MerchantReportJobAccepted,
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

const ACCEPTED: MerchantReportJobAccepted = {
  taskId: 'job-1',
  status: 'QUEUED',
  createdAt: '2026-12-20T01:00:00.000Z',
}

type ApprovalOutcome = 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'

interface CapturedTool {
  readonly name: string
  readonly description: string
  readonly execute: (args: Record<string, unknown>, exec: unknown) => Promise<unknown>
}

interface ApprovalCall {
  readonly toolName: string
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
  const submitJob = vi.fn(async () => options.submitted ?? { ok: true as const, value: ACCEPTED })
  const backend: MerchantReportToolBackend = { listReports, listShops, submitJob }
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
  return { approvalRequest, scheduleCreate, listReports, listShops, submitJob, call, definitions, dispose }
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
      submitJob: vi.fn(async () => ({ ok: true as const, value: ACCEPTED })),
    }, { preparedRequestTtlMs: 60_000, maxPreparedRequests: 2 })
    expect(registered).toHaveBeenCalledTimes(4)
    dispose()
  })
})
