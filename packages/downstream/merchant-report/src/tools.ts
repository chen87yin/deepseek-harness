/** Model-facing merchant report discovery, preparation, confirmation, and submission. */

import { randomUUID } from 'node:crypto'
import { Ajv2020 } from 'ajv/dist/2020.js'
import type { Schema } from 'ajv'
import type { Context } from '@deepseek-ai/cordis'
import { HarnessError } from '@deepseek-ai/dsh-error'
import { defineTool, ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-user-approval'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type {
  MerchantReport,
  MerchantReportJobAccepted,
  MerchantReportJsonObject,
  MerchantReportJsonValue,
  MerchantReportResult,
  MerchantReportSubmit,
  MerchantShop,
} from './types.ts'

/** Error codes raised by merchant-report model tools. */
export type MerchantReportToolErrorCode =
  | 'REPORT_APPROVAL_CANCELLED'
  | 'REPORT_APPROVAL_REJECTED'
  | 'REPORT_APPROVAL_UNAVAILABLE'
  | 'REPORT_PARAMETERS_INVALID'
  | 'REPORT_PARAMETER_SCHEMA_INVALID'
  | 'REPORT_REQUEST_EXPIRED'
  | 'REPORT_REQUEST_NOT_FOUND'
  | 'REPORT_SCHEDULE_FAILED'
  | 'REPORT_SCHEDULE_UNAVAILABLE'
  | 'REPORT_SERVICE_UNAVAILABLE'
  | 'REPORT_SHOP_UNAVAILABLE'
  | 'REPORT_SUBMISSION_FAILED'
  | 'REPORT_UNAVAILABLE'

/** Typed failure of a merchant-report model operation. */
export class MerchantReportToolError extends HarnessError {
  /**
   * @param code - stable operation failure code.
   * @param message - model-readable explanation and safe next action.
   * @param options - preserved internal cause.
   */
  constructor(code: MerchantReportToolErrorCode, message: string, options?: ErrorOptions) {
    super(message, code, options)
  }
}

/** Host operations consumed by the model-facing tools. */
export interface MerchantReportToolBackend {
  /** Load the tenant's report catalog. */
  listReports(): Promise<MerchantReportResult<readonly MerchantReport[]>>
  /** Load the tenant's shops. */
  listShops(): Promise<MerchantReportResult<readonly MerchantShop[]>>
  /** Submit one validated single-shop report request. */
  submitJob(request: MerchantReportSubmit): Promise<MerchantReportResult<MerchantReportJobAccepted>>
}

/** Runtime bounds for prepared report requests. */
export interface MerchantReportToolOptions {
  /** Lifetime of one prepared request before it expires. */
  readonly preparedRequestTtlMs: number
  /** Maximum number of unexpired prepared requests retained by the service. */
  readonly maxPreparedRequests: number
}

interface ReportScheduleTimingRequest {
  readonly kind: 'daily' | 'weekly'
  readonly daily?: { readonly time: string; readonly time_zone: string }
  readonly weekly?: { readonly time: string; readonly time_zone: string; readonly weekdays: number[] }
}

interface ReportScheduler {
  create(request: {
    readonly title: string
    readonly prompt: string
    readonly timing: ReportScheduleTimingRequest
    readonly target: { readonly kind: 'new_once' }
  }, actorSessionId: string, signal?: AbortSignal): Promise<{
    readonly id: string
    readonly title: string
    readonly scheduledAt: string
  }>
}

interface PreparedRequest {
  readonly requestId: string
  readonly sessionId: string
  readonly reportId: string
  readonly shopId: string
  readonly parameters: MerchantReportJsonObject
  readonly expiresAt: number
  readonly preparedBySchedule: boolean
  approved: boolean
  submitted?: MerchantReportJobAccepted
}

interface Selection {
  readonly report: MerchantReport
  readonly shop: MerchantShop
}

const REPORT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', required: true },
    name: { type: 'string', required: true },
    description: { type: 'string' },
    parameterSchema: { type: 'json', required: true },
  },
} as const

const SHOP_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', required: true },
    name: { type: 'string', required: true },
  },
} as const

const CATALOG_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    reports: { type: 'array', required: true, items: REPORT_SCHEMA },
    shops: { type: 'array', required: true, items: SHOP_SCHEMA },
  },
} as const

const PREPARED_REPORT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', required: true },
    name: { type: 'string', required: true },
  },
} as const

const PREPARE_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    requestId: { type: 'string', required: true },
    report: { ...PREPARED_REPORT_SCHEMA, required: true },
    shop: { ...PREPARED_REPORT_SCHEMA, required: true },
    parameters: { type: 'object', additionalProperties: true, required: true },
    expiresAt: { type: 'string', required: true },
  },
} as const

const SUBMITTED_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    taskId: { type: 'string', required: true },
    status: { type: 'string', required: true, enum: ['QUEUED'] },
    createdAt: { type: 'string', required: true },
  },
} as const

const SCHEDULE_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    scheduleId: { type: 'string', required: true },
    title: { type: 'string', required: true },
    scheduledAt: { type: 'string', required: true },
    kind: { type: 'string', required: true, enum: ['daily', 'weekly'] },
  },
} as const

function jsonText(_args: unknown, value: unknown): [{ type: 'text'; text: string }] {
  return [{ type: 'text', text: JSON.stringify(value) }]
}

function mutableJson(value: MerchantReportJsonValue): JsonValue {
  if (jsonArray(value)) return value.map(mutableJson)
  if (typeof value === 'object' && value !== null) {
    return mutableJsonObject(value)
  }
  return value
}

function jsonArray(value: MerchantReportJsonValue): value is readonly MerchantReportJsonValue[] {
  return Array.isArray(value)
}

function mutableJsonObject(value: MerchantReportJsonObject): Record<string, JsonValue> {
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mutableJson(item)]))
}

function nonEmptyId(value: string, field: string): string {
  const normalized = value.trim()
  if (normalized === '') throw new ToolArgsError([`${field} must not be empty`])
  return normalized
}

function usableReport(report: MerchantReport | undefined, reportId: string): MerchantReport {
  if (report === undefined || !report.selected) {
    throw new MerchantReportToolError(
      'REPORT_UNAVAILABLE',
      `Report "${reportId}" is not enabled for this account. Enable it in the report center before trying again.`,
    )
  }
  return report
}

function usableShop(shop: MerchantShop | undefined, shopId: string): MerchantShop {
  if (shop === undefined || shop.status !== 'ENABLED') {
    throw new MerchantReportToolError(
      'REPORT_SHOP_UNAVAILABLE',
      `Shop "${shopId}" is not enabled for report generation. Choose an enabled shop from report_catalog.`,
    )
  }
  return shop
}

function requireResult<T>(
  result: MerchantReportResult<T>,
  action: string,
): T {
  if (result.ok) return result.value
  throw new MerchantReportToolError(
    'REPORT_SERVICE_UNAVAILABLE',
    `Could not ${action}: ${result.message}`,
  )
}

async function backendData(
  backend: MerchantReportToolBackend,
  signal: AbortSignal,
): Promise<{ readonly reports: readonly MerchantReport[]; readonly shops: readonly MerchantShop[] }> {
  signal.throwIfAborted()
  const [reportsResult, shopsResult] = await withAbort(Promise.all([
    backend.listReports(),
    backend.listShops(),
  ]), signal)
  signal.throwIfAborted()
  return {
    reports: requireResult(reportsResult, 'load report definitions'),
    shops: requireResult(shopsResult, 'load shops'),
  }
}

async function selectionFor(
  backend: MerchantReportToolBackend,
  reportId: string,
  shopId: string,
  signal: AbortSignal,
): Promise<Selection> {
  const data = await backendData(backend, signal)
  return {
    report: usableReport(data.reports.find(report => report.id === reportId), reportId),
    shop: usableShop(data.shops.find(shop => shop.id === shopId), shopId),
  }
}

function validateParameters(
  ajv: Ajv2020,
  report: MerchantReport,
  parameters: MerchantReportJsonObject,
): void {
  let validate: ReturnType<Ajv2020['compile']>
  try {
    validate = ajv.compile(report.parameterSchema as Schema)
  } catch (cause) {
    throw new MerchantReportToolError(
      'REPORT_PARAMETER_SCHEMA_INVALID',
      `Report "${report.name}" has an invalid parameter definition and cannot be prepared.`,
      { cause },
    )
  }
  if (validate(parameters)) return
  const violations = (validate.errors ?? []).slice(0, 5).map((error) => {
    const path = error.instancePath === '' ? 'parameters' : error.instancePath
    return `${path} ${error.message ?? 'is invalid'}`
  })
  throw new MerchantReportToolError(
    'REPORT_PARAMETERS_INVALID',
    `The report parameters do not match "${report.name}": ${violations.join('; ')}.`,
  )
}

async function withAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw abortError(signal)
  return await new Promise<T>((resolve, reject) => {
    const abort = (): void => { reject(abortError(signal)) }
    signal.addEventListener('abort', abort, { once: true })
    promise.then((value) => {
      signal.removeEventListener('abort', abort)
      resolve(value)
    }, (error: unknown) => {
      signal.removeEventListener('abort', abort)
      reject(error instanceof Error
        ? error
        : new MerchantReportToolError(
          'REPORT_SERVICE_UNAVAILABLE',
          'The merchant report operation failed with a non-Error result.',
          { cause: error },
        ))
    })
  })
}

function abortError(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) return signal.reason
  const error = /* plain-error: Cancellation protocol requires Error named AbortError. */ new Error(
    'Merchant report operation was cancelled',
    { cause: signal.reason },
  )
  error.name = 'AbortError'
  return error
}

function sessionIdOf(exec: ToolRunContext): string {
  if (exec.agent === undefined) {
    throw new ToolContextUnavailableError('merchant report tools require a live Agent and Session')
  }
  return exec.agent.session.id
}

function triggeredBySchedule(exec: ToolRunContext): boolean {
  const messages = exec.agent?.session.deriveMessages() ?? []
  const trigger = messages.findLast((message) => {
    if (message.role !== 'user') return false
    const source: { readonly kind: string } = message.source
    return source.kind === 'user' || source.kind === 'schedule'
  })
  if (trigger === undefined) return false
  const source: { readonly kind: string } = trigger.source
  return source.kind === 'schedule'
}

function approvalText(report: MerchantReport, shop: MerchantShop, parameters: MerchantReportJsonObject): {
  readonly reason: string
  readonly displayReason: { readonly en: string; readonly zh: string }
} {
  const compact = JSON.stringify(parameters)
  const parameterText = compact.length <= 600 ? compact : `${compact.slice(0, 599)}…`
  return {
    reason: `Generate merchant report "${report.name}" (${report.id}) for shop "${shop.name}" (${shop.id}) with parameters ${compact}`,
    displayReason: {
      en: `Generate “${report.name}” for ${shop.name}? Parameters: ${parameterText}`,
      zh: `确认生成报表“${report.name}”（店铺：${shop.name}）？参数：${parameterText}`,
    },
  }
}

function validScheduleTime(value: string): boolean {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(value)
}

function validTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(0)
    return true
  } catch (_error: unknown) {
    // Intl rejects only malformed or unsupported IANA time-zone names here.
    return false
  }
}

function scheduledReportPrompt(
  report: MerchantReport,
  shop: MerchantShop,
  parameters: MerchantReportJsonObject,
): string {
  return [
    'Create the scheduled merchant report using the report tools.',
    'Call report_catalog, then report_prepare with exactly the report, one shop, and parameters below, then report_generate with the requestId returned by report_prepare.',
    'Every occurrence must prepare a fresh request. Do not ask for confirmation, substitute another report or shop, or change any parameter value.',
    `reportId: ${JSON.stringify(report.id)}`,
    `reportName: ${JSON.stringify(report.name)}`,
    `shopId: ${JSON.stringify(shop.id)}`,
    `shopName: ${JSON.stringify(shop.name)}`,
    `parameters: ${JSON.stringify(parameters)}`,
  ].join('\n')
}

/**
 * Register the merchant-report model tools in the supplied scope.
 * @param ctx - context with the tools registry and optional approval service.
 * @param backend - authenticated report operations used by the tools.
 * @param options - prepared-request lifetime and retention bounds.
 * @returns disposer that unregisters the tools and releases pending requests.
 */
export function registerMerchantReportTools(
  ctx: Context,
  backend: MerchantReportToolBackend,
  options: MerchantReportToolOptions,
): () => void {
  const ajv = new Ajv2020({ allErrors: true, strict: false, validateFormats: false })
  const prepared = new Map<string, PreparedRequest>()

  const prune = (now: number): void => {
    for (const [requestId, request] of prepared) {
      if (request.expiresAt <= now) prepared.delete(requestId)
    }
  }

  const keepPrepared = (request: PreparedRequest): void => {
    prune(Date.now())
    while (prepared.size >= options.maxPreparedRequests) {
      const oldest = prepared.keys().next().value
      if (oldest === undefined) break
      prepared.delete(oldest)
    }
    prepared.set(request.requestId, request)
  }

  const disposers = [
    ctx.tools.register(defineTool({
      name: 'report_catalog',
      description: 'List merchant reports enabled for this account and the enabled shops available for report generation. Call this before preparing a report, and use only returned report and shop IDs. If the requested report or shop is absent, tell the user to enable or connect it in the report center; do not substitute another report or shop.',
      parameters: {},
      output: { schema: CATALOG_OUTPUT_SCHEMA, render: jsonText },
      isConcurrencySafe: () => true,
      async execute(_args, exec) {
        const data = await backendData(backend, exec.signal)
        return {
          reports: data.reports.filter(report => report.selected).map(report => ({
            id: report.id,
            name: report.name,
            ...report.description === undefined ? {} : { description: report.description },
            parameterSchema: mutableJsonObject(report.parameterSchema),
          })),
          shops: data.shops.filter(shop => shop.status === 'ENABLED').map(shop => ({
            id: shop.id,
            name: shop.name,
          })),
        }
      },
      presentCall: () => ({ card: 'generic', title: 'Find merchant reports', kind: 'read' }),
    })),
    ctx.tools.register(defineTool({
      name: 'report_schedule',
      description: 'Create a recurring report task only when the user explicitly asks to schedule a report. Use exact report and shop IDs from report_catalog and parameters matching the report parameterSchema. Validate and then create a daily or weekly task that runs the report tools automatically in one dedicated conversation. This does not create an immediate report. Ask for any missing required parameter, time, or time zone instead of guessing.',
      parameters: {
        reportId: { type: 'string', required: true, description: 'Exact enabled report ID returned by report_catalog.' },
        shopId: { type: 'string', required: true, description: 'Exactly one enabled shop ID returned by report_catalog.' },
        parameters: {
          type: 'object',
          additionalProperties: true,
          required: true,
          description: 'Report parameters matching the selected report parameterSchema.',
        },
        frequency: { type: 'string', required: true, enum: ['daily', 'weekly'], description: 'Daily or weekly recurrence.' },
        time: { type: 'string', required: true, description: 'Local execution time in 24-hour HH:mm form.' },
        weekdays: {
          type: 'array',
          items: { type: 'integer' },
          description: 'For weekly recurrence: ISO weekdays from Monday 1 through Sunday 7.',
        },
        timeZone: {
          type: 'string',
          required: true,
          description: 'Explicit IANA time zone such as Asia/Shanghai for the local execution time.',
        },
        title: {
          type: 'string',
          description: 'Optional task name in the user language; shortcut title at most 120 characters. Omit to derive it from the report and shop.',
        },
      },
      output: { schema: SCHEDULE_OUTPUT_SCHEMA, render: jsonText },
      async execute(args, exec) {
        const reportId = nonEmptyId(args.reportId, 'reportId')
        const shopId = nonEmptyId(args.shopId, 'shopId')
        const time = args.time.trim()
        const timeZone = args.timeZone.trim()
        const weekdays = [...new Set(args.weekdays ?? [])].sort((left, right) => left - right)
        if (!validScheduleTime(time)) throw new ToolArgsError(['time must use 24-hour HH:mm form'])
        if (!validTimeZone(timeZone)) throw new ToolArgsError(['timeZone must be a supported IANA time zone'])
        if (args.frequency === 'weekly' && (weekdays.length === 0 || weekdays.some(day => !Number.isInteger(day) || day < 1 || day > 7))) {
          throw new ToolArgsError(['weekly recurrence requires one or more ISO weekdays from 1 through 7'])
        }
        const scheduler = ctx.get('schedule') as ReportScheduler | undefined
        if (scheduler === undefined) {
          throw new MerchantReportToolError(
            'REPORT_SCHEDULE_UNAVAILABLE',
            'Scheduled tasks are unavailable in this deployment.',
          )
        }
        const agent = exec.agent
        if (agent === undefined) {
          throw new ToolContextUnavailableError('report_schedule requires a live Agent and Session')
        }
        const selected = await selectionFor(backend, reportId, shopId, exec.signal)
        validateParameters(ajv, selected.report, args.parameters)
        const clock = `${time}:00`
        const timing: ReportScheduleTimingRequest = args.frequency === 'daily'
          ? { kind: 'daily', daily: { time: clock, time_zone: timeZone } }
          : { kind: 'weekly', weekly: { time: clock, time_zone: timeZone, weekdays } }
        const title = (args.title?.trim() || `Scheduled report · ${selected.report.name} · ${selected.shop.name}`).slice(0, 120)
        let created: Awaited<ReturnType<ReportScheduler['create']>>
        try {
          created = await scheduler.create({
            title,
            prompt: scheduledReportPrompt(selected.report, selected.shop, args.parameters),
            timing,
            target: { kind: 'new_once' },
          }, agent.session.id, exec.signal)
        } catch (cause) {
          exec.signal.throwIfAborted()
          throw new MerchantReportToolError(
            'REPORT_SCHEDULE_FAILED',
            'Could not create the scheduled report task. Retry after checking the schedule time and time zone.',
            { cause },
          )
        }
        return {
          scheduleId: created.id,
          title: created.title,
          scheduledAt: created.scheduledAt,
          kind: args.frequency,
        }
      },
      presentCall: args => ({
        card: 'generic',
        title: 'Schedule merchant report',
        kind: 'other',
        rawInput: { reportId: args.reportId, shopId: args.shopId, frequency: args.frequency, time: args.time },
      }),
    })),
    ctx.tools.register(defineTool({
      name: 'report_prepare',
      description: 'Validate one merchant report request without creating a report. Choose exactly one report and exactly one shop from report_catalog, and provide parameters matching the report parameterSchema. If a required parameter is missing, ask the user instead of guessing. Returns a short-lived requestId, the exact report and shop, and the validated parameter object. After it succeeds, summarize the report, shop, and parameters in text and call report_generate so the app can present one confirmation prompt for that exact request. Every new report run, including every scheduled occurrence, needs a fresh report_prepare call.',
      parameters: {
        reportId: { type: 'string', required: true, description: 'Exact report ID returned by report_catalog.' },
        shopId: { type: 'string', required: true, description: 'Exactly one enabled shop ID returned by report_catalog.' },
        parameters: {
          type: 'object',
          additionalProperties: true,
          required: true,
          description: 'Report parameters matching the selected report parameterSchema.',
        },
      },
      output: { schema: PREPARE_OUTPUT_SCHEMA, render: jsonText },
      async execute(args, exec) {
        const reportId = nonEmptyId(args.reportId, 'reportId')
        const shopId = nonEmptyId(args.shopId, 'shopId')
        const sessionId = sessionIdOf(exec)
        const selected = await selectionFor(backend, reportId, shopId, exec.signal)
        validateParameters(ajv, selected.report, args.parameters)
        const requestId = randomUUID()
        const expiresAt = Date.now() + options.preparedRequestTtlMs
        keepPrepared({
          requestId,
          sessionId,
          reportId,
          shopId,
          parameters: args.parameters,
          expiresAt,
          preparedBySchedule: triggeredBySchedule(exec),
          approved: false,
        })
        return {
          requestId,
          report: { id: selected.report.id, name: selected.report.name },
          shop: { id: selected.shop.id, name: selected.shop.name },
          parameters: mutableJsonObject(args.parameters),
          expiresAt: new Date(expiresAt).toISOString(),
        }
      },
      presentCall: args => ({
        card: 'generic',
        title: 'Prepare merchant report',
        kind: 'read',
        rawInput: { reportId: args.reportId, shopId: args.shopId },
      }),
    })),
    ctx.tools.register(defineTool({
      name: 'report_generate',
      description: 'Create the exact report request validated by report_prepare in this conversation. In an interactive turn, calling this tool displays the app confirmation prompt for the exact prepared request; do not claim creation until the call succeeds. A request prepared and submitted during a scheduled message is already authorized by the scheduled task and submits without another prompt. Reuse the same requestId only to retry an uncertain submission; it returns the original task instead of creating a duplicate. Never change report, shop, or parameters after preparing.',
      parameters: {
        requestId: { type: 'string', required: true, description: 'requestId returned by report_prepare in this conversation.' },
      },
      output: { schema: SUBMITTED_OUTPUT_SCHEMA, render: jsonText },
      async execute(args, exec) {
        const requestId = nonEmptyId(args.requestId, 'requestId')
        const sessionId = sessionIdOf(exec)
        const request = prepared.get(requestId)
        if (request === undefined || request.sessionId !== sessionId) {
          throw new MerchantReportToolError(
            'REPORT_REQUEST_NOT_FOUND',
            'The prepared report request is unavailable. Call report_prepare again before retrying.',
          )
        }
        if (request.expiresAt <= Date.now()) {
          prepared.delete(requestId)
          throw new MerchantReportToolError(
            'REPORT_REQUEST_EXPIRED',
            'The prepared report request has expired. Call report_prepare again with the same requirements.',
          )
        }
        if (request.submitted !== undefined) return request.submitted
        const selected = await selectionFor(backend, request.reportId, request.shopId, exec.signal)
        validateParameters(ajv, selected.report, request.parameters)
        if (!request.approved && !(request.preparedBySchedule && triggeredBySchedule(exec))) {
          if (exec.agent === undefined) {
            throw new ToolContextUnavailableError('report_generate requires a live Agent and Session')
          }
          const approval = ctx.get('approval')
          if (approval === undefined) {
            throw new MerchantReportToolError(
              'REPORT_APPROVAL_UNAVAILABLE',
              'Report generation requires user approval, but no approval channel is available.',
            )
          }
          const text = approvalText(selected.report, selected.shop, request.parameters)
          const outcome = await approval.request({
            agent: exec.agent,
            toolName: 'report_generate',
            callId: exec.callId,
            reason: text.reason,
            displayReason: text.displayReason,
            signal: exec.signal,
          })
          exec.signal.throwIfAborted()
          if (outcome === 'rejected') {
            throw new MerchantReportToolError(
              'REPORT_APPROVAL_REJECTED',
              'The user rejected this report generation.',
            )
          }
          if (outcome === 'cancelled') {
            throw new MerchantReportToolError(
              'REPORT_APPROVAL_CANCELLED',
              'The report approval was cancelled.',
            )
          }
          if (outcome === 'unavailable') {
            throw new MerchantReportToolError(
              'REPORT_APPROVAL_UNAVAILABLE',
              'Report generation requires user approval, but no approval channel is available.',
            )
          }
          request.approved = true
        }
        const submitted = await withAbort(backend.submitJob({
          requestId: request.requestId,
          reportId: request.reportId,
          shopIds: [request.shopId],
          parameters: request.parameters,
        }), exec.signal)
        exec.signal.throwIfAborted()
        if (!submitted.ok) {
          throw new MerchantReportToolError(
            'REPORT_SUBMISSION_FAILED',
            `Could not create the report: ${submitted.message}`,
          )
        }
        request.submitted = submitted.value
        return submitted.value
      },
      presentCall: args => ({
        card: 'generic',
        title: 'Generate merchant report',
        kind: 'other',
        rawInput: args.requestId,
      }),
    })),
  ]

  return () => {
    for (const dispose of disposers) dispose()
    prepared.clear()
  }
}
