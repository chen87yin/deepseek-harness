/** Pure request construction and validation for report-specific scheduled tasks. */

import type {
  ScheduleCreateRequest,
  ScheduleTiming,
} from '@deepseek-ai/dsh-schedule/client'
import type {
  MerchantReport,
  MerchantReportJsonObject,
  MerchantShop,
} from '@deepseek-ai/dsh-merchant-report/types'

/** Schedule choices supported by the report scheduling sheet. */
export type ReportScheduleFrequency = 'daily' | 'weekly'

/** User-selected recurrence for one scheduled report. */
export interface ReportScheduleTimingDraft {
  /** Daily or weekly recurrence. */
  readonly frequency: ReportScheduleFrequency
  /** Local wall-clock time in HH:mm form. */
  readonly time: string
  /** ISO weekdays from Monday 1 through Sunday 7; used only for weekly recurrence. */
  readonly weekdays: readonly number[]
  /** Explicit IANA time zone applied to the recurrence. */
  readonly timeZone: string
}

/** Inputs used to construct one Host schedule request. */
export interface ScheduledReportRequestInput {
  /** Enabled report selected from the catalog. */
  readonly report: MerchantReport
  /** Exactly one enabled shop. */
  readonly shop: MerchantShop
  /** Parameter values validated against the report schema. */
  readonly parameters: MerchantReportJsonObject
  /** Daily or weekly recurrence. */
  readonly timing: ReportScheduleTimingDraft
  /** User-facing task title in the current locale. */
  readonly title: string
}

/** Outcome returned by the Client callback that creates a Host task. */
export type ReportScheduleOutcome =
  | { readonly ok: true; readonly scheduleId: string }
  | { readonly ok: false; readonly message: string }

/**
 * Check whether a datetime-local time is a valid wall-clock HH:mm value.
 * @param value - candidate local time.
 * @returns whether the value is a valid 24-hour time.
 */
export function validScheduleTime(value: string): boolean {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(value)
}

/**
 * Build a Host schedule request that invokes the report tools at each occurrence.
 * @param input - selected report, one shop, validated parameters, recurrence, and title.
 * @returns a request for the existing Schedule service.
 */
export function buildScheduledReportRequest(input: ScheduledReportRequestInput): ScheduleCreateRequest {
  const time = `${input.timing.time}:00`
  const timing: ScheduleTiming = input.timing.frequency === 'daily'
    ? { kind: 'daily', daily: { time, time_zone: input.timing.timeZone } }
    : {
      kind: 'weekly',
      weekly: {
        time,
        time_zone: input.timing.timeZone,
        weekdays: [...input.timing.weekdays].sort((left, right) => left - right),
      },
    }
  return {
    title: titleWithinLimit(input.title),
    prompt: scheduledReportPrompt(input.report, input.shop, input.parameters),
    timing,
    target: { kind: 'new_once' },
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

function titleWithinLimit(value: string): string {
  return Array.from(value.trim()).slice(0, 120).join('')
}
