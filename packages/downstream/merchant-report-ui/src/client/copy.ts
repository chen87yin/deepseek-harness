/** Shared copy interpolation and report-value formatting for the report center UI. */

import type {
  MerchantReport,
  MerchantReportJsonObject,
  MerchantReportJsonValue,
} from '@deepseek-ai/dsh-merchant-report/types'
import type { ReportCenterCopyKey } from './locales.ts'
import { formatJobDuration, formatJobTime } from './job-list.ts'
import type {
  ParameterField,
  ParameterFieldKind,
  ParameterFormState,
} from './parameter-form.ts'
import { parameterFields } from './parameter-form.ts'

/** One frozen report parameter prepared for readable display. */
export interface ReportParameterDisplay {
  /** Stable parameter key from the report schema or frozen value. */
  readonly key: string
  /** Localized schema title, or the original key when no title exists. */
  readonly label: string
  /** Readable value text. */
  readonly value: string
  /** Whether the value is machine-like and should use tabular or code typography. */
  readonly mono: boolean
}

/**
 * Interpolate `{name}` placeholders in localized copy.
 * @param t - bound locale lookup.
 * @param key - copy key whose value may contain placeholders.
 * @param values - replacement values keyed by placeholder name.
 * @returns localized text with known placeholders replaced.
 */
export function formatCopy(
  t: (key: ReportCenterCopyKey) => string,
  key: ReportCenterCopyKey,
  values: Readonly<Record<string, string>> = {},
): string {
  return t(key).replace(/\{([a-zA-Z]+)\}/gu, (placeholder, name: string) => values[name] ?? placeholder)
}

/**
 * Resolve the localized type-label key for one supported parameter kind.
 * @param kind - schema-derived parameter kind.
 * @returns copy key describing the parameter type.
 */
export function parameterKindKey(kind: ParameterFieldKind): ReportCenterCopyKey {
  switch (kind) {
    case 'text': return 'create.prompt.kind.text'
    case 'integer': return 'create.prompt.kind.integer'
    case 'number': return 'create.prompt.kind.number'
    case 'date': return 'create.prompt.kind.date'
    case 'dateRange': return 'create.prompt.kind.dateRange'
    case 'boolean': return 'create.prompt.kind.boolean'
    case 'enum': return 'create.prompt.kind.enum'
    case 'json': return 'create.prompt.kind.json'
  }
}

/**
 * Format one current form value for a live summary.
 * @param field - schema-mapped form field.
 * @param value - current form value.
 * @param t - bound locale lookup.
 * @returns readable value, or `undefined` while the field is not filled.
 */
export function parameterFormSummaryValue(
  field: ParameterField,
  value: ParameterFormState[string] | undefined,
  t: (key: ReportCenterCopyKey) => string,
): string | undefined {
  if (value === undefined) return undefined
  if (field.kind === 'dateRange') {
    if (typeof value !== 'object') return undefined
    const from = value.from.trim()
    const to = value.to.trim()
    if (from === '' || to === '') return undefined
    return formatCopy(t, 'form.rangeValue', { from, to })
  }
  if (typeof value === 'boolean') return t(value ? 'form.booleanYes' : 'form.booleanNo')
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed === '' ? undefined : trimmed
  }
  return undefined
}

/**
 * Format frozen run parameters with schema titles and readable values.
 * @param report - report definition used to resolve parameter titles and kinds.
 * @param parameters - frozen parameter object from the run detail.
 * @param t - bound locale lookup.
 * @returns ordered parameter rows for the run detail sheet.
 */
export function reportParameterEntries(
  report: MerchantReport | undefined,
  parameters: MerchantReportJsonObject,
  t: (key: ReportCenterCopyKey) => string,
): readonly ReportParameterDisplay[] {
  const fields = report === undefined ? [] : parameterFields(report.parameterSchema)
  const entries: ReportParameterDisplay[] = []
  const used = new Set<string>()
  for (const field of fields) {
    if (!Object.hasOwn(parameters, field.key)) continue
    used.add(field.key)
    const raw = parameters[field.key]
    if (raw === undefined) continue
    const value = reportParameterValue(field, raw, t)
    if (value !== undefined) {
      entries.push({
        key: field.key,
        label: field.label,
        value,
        mono: field.kind === 'text' || field.kind === 'integer' || field.kind === 'number' || field.kind === 'json',
      })
    }
  }
  for (const [key, raw] of Object.entries(parameters)) {
    if (used.has(key)) continue
    const value = rawParameterValue(raw, t)
    if (value !== undefined) entries.push({ key, label: key, value, mono: true })
  }
  return entries
}

/**
 * Format one run's elapsed time using the report-center copy dictionary.
 * @param createdAt - ISO submission timestamp.
 * @param finishedAt - ISO completion timestamp, when available.
 * @param t - bound locale lookup.
 * @returns localized duration or the missing-value placeholder.
 */
export function formatJobDurationLabel(
  createdAt: string,
  finishedAt: string | undefined,
  t: (key: ReportCenterCopyKey) => string,
): string {
  return formatJobDuration(createdAt, finishedAt, {
    missing: t('jobs.durationMissing'),
    seconds: t('jobs.durationSeconds'),
    minutes: t('jobs.durationMinutes'),
    hours: t('jobs.durationHours'),
  })
}

/**
 * Format a run timestamp as a date-only label for the detail header.
 * @param value - ISO timestamp.
 * @param missing - placeholder when the timestamp is absent.
 * @param locale - display locale; omitted uses the browser default.
 * @returns localized date-only text, or the original value when unparseable.
 */
export function formatJobDate(value: string | undefined, missing: string, locale?: string): string {
  if (value === undefined) return missing
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return value
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(timestamp)
}

/**
 * Format one run timestamp for display without exposing serialized precision.
 * @param value - ISO timestamp.
 * @param missing - placeholder when the timestamp is absent.
 * @param locale - display locale; omitted uses the browser default.
 * @returns localized date and time text.
 */
export function formatReportJobTime(value: string | undefined, missing: string, locale?: string): string {
  return formatJobTime(value, missing, locale)
}

function reportParameterValue(
  field: ParameterField,
  value: MerchantReportJsonValue,
  t: (key: ReportCenterCopyKey) => string,
): string | undefined {
  if (field.kind === 'dateRange') {
    const object = jsonObject(value)
    const from = object?.from
    const to = object?.to
    if (typeof from === 'string' && typeof to === 'string') {
      return formatCopy(t, 'form.rangeValue', { from, to })
    }
  }
  if (field.kind === 'boolean' && typeof value === 'boolean') {
    return t(value ? 'form.booleanYes' : 'form.booleanNo')
  }
  return rawParameterValue(value, t)
}

function rawParameterValue(
  value: MerchantReportJsonValue,
  t: (key: ReportCenterCopyKey) => string,
): string | undefined {
  if (value === null) return undefined
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed === '' ? undefined : trimmed
  }
  if (typeof value === 'number') return String(value)
  if (typeof value === 'boolean') return t(value ? 'form.booleanYes' : 'form.booleanNo')
  if (isJsonArray(value)) {
    const items = value
      .map(item => rawParameterValue(item, t))
      .filter((item): item is string => item !== undefined)
    return items.length === 0 ? undefined : items.join(t('jobs.listSeparator'))
  }
  const object = jsonObject(value)
  const from = object?.from
  const to = object?.to
  if (typeof from === 'string' && typeof to === 'string') {
    return formatCopy(t, 'form.rangeValue', { from, to })
  }
  return JSON.stringify(value)
}

function jsonObject(
  value: MerchantReportJsonValue | undefined,
): { readonly [key: string]: MerchantReportJsonValue } | undefined {
  if (value === undefined || value === null || typeof value !== 'object' || isJsonArray(value)) return undefined
  return value
}

function isJsonArray(value: MerchantReportJsonValue | undefined): value is readonly MerchantReportJsonValue[] {
  return Array.isArray(value)
}
