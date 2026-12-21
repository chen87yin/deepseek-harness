/** Pure formatting and URL-safety helpers for report run history. */

import type {
  MerchantReportArtifact,
  MerchantReportJobStatus,
  MerchantReportJsonObject,
  MerchantShop,
} from '@deepseek-ai/dsh-merchant-report/types'
import type { ReportCenterCopyKey } from './locales.ts'

/**
 * Whether an artifact URL may be opened by the Client.
 * @param value - direct artifact URL from the report service.
 * @returns whether the URL parses and uses HTTP or HTTPS.
 */
export function safeArtifactUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch (_error: unknown) {
    return false
  }
}

/**
 * Keep only artifacts whose direct download URL uses HTTP(S).
 * @param artifacts - artifacts returned for one successful run.
 * @returns artifacts safe for an external download action.
 */
export function safeArtifacts(
  artifacts: readonly MerchantReportArtifact[],
): readonly MerchantReportArtifact[] {
  return artifacts.filter(artifact => safeArtifactUrl(artifact.downloadUrl))
}

/**
 * Resolve frozen shop IDs to current shop names, retaining unknown IDs.
 * @param ids - shop identities frozen at submission.
 * @param shops - current shop catalog.
 * @returns display names aligned with the frozen IDs.
 */
export function shopNames(ids: readonly string[], shops: readonly MerchantShop[]): readonly string[] {
  return ids.map(id => shops.find(shop => shop.id === id)?.name ?? id)
}

/** Localized templates used to format frozen parameter values. */
export interface ParameterSummaryFormat {
  /** Template containing `{key}` and `{value}`. */
  readonly entry: string
  /** Template containing `{from}` and `{to}`. */
  readonly range: string
}

/** Localized templates used to format a completed job's elapsed time. */
export interface JobDurationFormat {
  /** Placeholder when no valid completion time exists. */
  readonly missing: string
  /** Seconds template containing `{seconds}`. */
  readonly seconds: string
  /** Minutes and seconds template containing `{minutes}` and `{seconds}`. */
  readonly minutes: string
  /** Hours and minutes template containing `{hours}` and `{minutes}`. */
  readonly hours: string
}

/**
 * Format one job's elapsed time from its submission and completion timestamps.
 * @param createdAt - ISO-8601 submission time.
 * @param finishedAt - ISO-8601 completion time, when available.
 * @param format - localized time templates.
 * @returns formatted elapsed time or the missing-value placeholder.
 */
export function formatJobDuration(
  createdAt: string,
  finishedAt: string | undefined,
  format: JobDurationFormat,
): string {
  if (finishedAt === undefined) return format.missing
  const elapsed = Date.parse(finishedAt) - Date.parse(createdAt)
  if (!Number.isFinite(elapsed) || elapsed < 0) return format.missing
  const seconds = Math.floor(elapsed / 1000)
  if (seconds < 60) return format.seconds.replace('{seconds}', String(seconds))
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) {
    return format.minutes
      .replace('{minutes}', String(minutes))
      .replace('{seconds}', String(seconds % 60))
  }
  const hours = Math.floor(minutes / 60)
  return format.hours
    .replace('{hours}', String(hours))
    .replace('{minutes}', String(minutes % 60))
}

/**
 * Format one job timestamp for display without exposing its serialized precision.
 * @param value - ISO-8601 timestamp.
 * @param missing - localized placeholder when the timestamp is absent.
 * @param locale - display locale; omitted uses the browser default.
 * @returns a localized date and time, the original value when unparseable, or the missing placeholder.
 */
export function formatJobTime(
  value: string | undefined,
  missing: string,
  locale?: string,
): string {
  if (value === undefined) return missing
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return value
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(timestamp)
}

/**
 * Format frozen parameters as readable text for the detail panel.
 * @param parameters - parameter object frozen at submission.
 * @param format - localized entry, range, and list templates.
 * @returns one line per parameter.
 */
export function formatParameterSummary(parameters: MerchantReportJsonObject, format: ParameterSummaryFormat): string {
  const entries = Object.entries(parameters).map(([key, value]) => {
    const object = objectValue(value)
    if (typeof object?.from === 'string' && typeof object.to === 'string') {
      const range = format.range.replace('{from}', object.from).replace('{to}', object.to)
      return format.entry.replace('{key}', key).replace('{value}', range)
    }
    return format.entry
      .replace('{key}', key)
      .replace('{value}', typeof value === 'string' ? value : JSON.stringify(value))
  })
  return entries.join('\n')
}

/**
 * Resolve a wire status to its localized copy key.
 * @param status - report job lifecycle state.
 * @returns report-center copy key for the status label.
 */
export function jobStatusKey(status: MerchantReportJobStatus): ReportCenterCopyKey {
  switch (status) {
    case 'QUEUED': return 'status.queued'
    case 'RUNNING': return 'status.running'
    case 'SUCCEEDED': return 'status.succeeded'
    case 'FAILED': return 'status.failed'
    case 'CANCELED': return 'status.canceled'
  }
}

/**
 * Resolve a job state to the shared tag tone.
 * @param status - report job lifecycle state.
 * @returns semantic tag tone for the state.
 */
export function jobStatusTone(status: MerchantReportJobStatus): 'success' | 'warning' | 'info' | 'danger' | 'neutral' {
  switch (status) {
    case 'QUEUED': return 'warning'
    case 'RUNNING': return 'info'
    case 'SUCCEEDED': return 'success'
    case 'FAILED': return 'danger'
    case 'CANCELED': return 'neutral'
  }
}

function objectValue(
  value: import('@deepseek-ai/dsh-merchant-report/types').MerchantReportJsonValue,
): { readonly [key: string]: import('@deepseek-ai/dsh-merchant-report/types').MerchantReportJsonValue } | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as { readonly [key: string]: import('@deepseek-ai/dsh-merchant-report/types').MerchantReportJsonValue }
    : undefined
}
