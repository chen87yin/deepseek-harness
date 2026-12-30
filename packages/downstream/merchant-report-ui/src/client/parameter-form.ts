/** Pure JSON Schema mapping for report generation forms. */

import type {
  MerchantReportJsonObject,
  MerchantReportJsonValue,
} from '@deepseek-ai/dsh-merchant-report/types'

/** Supported visual field kinds. */
export type ParameterFieldKind = 'text' | 'integer' | 'number' | 'date' | 'dateRange' | 'boolean' | 'enum' | 'json'

/** One top-level report parameter field. */
export interface ParameterField {
  /** Top-level JSON property key. */
  readonly key: string
  /** Schema title, or the key when no title is present. */
  readonly label: string
  /** Optional schema description. */
  readonly description?: string | undefined
  /** Whether the report requires this field. */
  readonly required: boolean
  /** Visual field kind. */
  readonly kind: ParameterFieldKind
  /** Enum values when `kind` is `enum`. */
  readonly options?: readonly string[]
}

/** Form-local value for one mapped field. */
export type ParameterFieldValue = string | boolean | { readonly from: string; readonly to: string }

/** Form state keyed by top-level schema property. */
export type ParameterFormState = Record<string, ParameterFieldValue>

/** Local validation keys rendered through report-center copy. */
export type ParameterErrorKey =
  | 'required'
  | 'invalidJson'
  | 'invalidNumber'
  | 'dateIncomplete'
  | 'dateOrder'

/** Successful built parameters or field-local validation errors. */
export type ParameterBuildResult =
  | { readonly ok: true; readonly value: MerchantReportJsonObject }
  | { readonly ok: false; readonly errors: Readonly<Record<string, ParameterErrorKey>> }

/**
 * Map a report schema root to supported top-level fields.
 * @param schema - JSON Schema 2020-12 object from the report catalog.
 * @returns fields in `x-order` order, preserving source order for ties.
 */
export function parameterFields(schema: MerchantReportJsonObject): readonly ParameterField[] {
  const root = record(schema)
  const properties = record(root?.properties)
  if (properties === undefined) return []
  const required = new Set(stringArray(root?.required))
  return Object.entries(properties)
    .map(([key, value], index) => ({ key, value: record(value), index }))
    .sort((left, right) => order(left.value, left.index) - order(right.value, right.index))
    .flatMap(({ key, value }) => {
      if (value === undefined) return []
      const description = string(value.description)
      return [{
        key,
        label: string(value.title) ?? key,
        ...(description === undefined ? {} : { description }),
        required: required.has(key),
        ...fieldKind(value),
      }]
    })
}

/**
 * Build the initial controlled state for one set of fields.
 * @param fields - mapped parameter fields.
 * @returns one initial value per field.
 */
export function initialParameterState(fields: readonly ParameterField[]): ParameterFormState {
  return Object.fromEntries(fields.map(field => [field.key, initialValue(field)]))
}

/**
 * Validate required and typed field values.
 * @param fields - mapped parameter fields.
 * @param state - current controlled values.
 * @returns field-local errors; an empty object means valid.
 */
export function validateParameterState(
  fields: readonly ParameterField[],
  state: ParameterFormState,
): Readonly<Record<string, ParameterErrorKey>> {
  const errors: Record<string, ParameterErrorKey> = {}
  for (const field of fields) {
    const value = state[field.key]
    if (field.kind === 'dateRange') {
      const range = dateRange(value)
      if (range.from === '' || range.to === '') {
        if (field.required || range.from !== '' || range.to !== '') errors[field.key] = 'dateIncomplete'
        continue
      }
      if (range.from > range.to) {
        errors[field.key] = 'dateOrder'
      }
      continue
    }
    if (value === undefined || value === '' || value === false && field.required && field.kind !== 'boolean') {
      if (field.required) errors[field.key] = 'required'
      continue
    }
    if ((field.kind === 'integer' || field.kind === 'number') && typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value)
      if (!Number.isFinite(parsed) || field.kind === 'integer' && !Number.isInteger(parsed)) {
        errors[field.key] = 'invalidNumber'
      }
    }
    if (field.kind === 'json' && typeof value === 'string' && value.trim() !== '') {
      try {
        JSON.parse(value)
      } catch (_error: unknown) {
        errors[field.key] = 'invalidJson'
      }
    }
  }
  return errors
}

/**
 * Convert form-local values into the JSON parameter object sent to the Host.
 * @param fields - mapped parameter fields.
 * @param state - current controlled values.
 * @returns parsed parameter object or field-local errors.
 */
export function buildParameterValues(
  fields: readonly ParameterField[],
  state: ParameterFormState,
): ParameterBuildResult {
  const errors = validateParameterState(fields, state)
  if (Object.keys(errors).length > 0) return { ok: false, errors }
  const values: Record<string, MerchantReportJsonValue> = {}
  for (const field of fields) {
    const value = state[field.key]
    if (field.kind === 'dateRange') {
      const range = dateRange(value)
      if (range.from !== '' && range.to !== '') values[field.key] = { from: range.from, to: range.to }
      continue
    }
    if (value === undefined || value === '') continue
    switch (field.kind) {
      case 'boolean':
        values[field.key] = value === true
        break
      case 'integer':
        values[field.key] = Math.trunc(Number(value))
        break
      case 'number':
        values[field.key] = Number(value)
        break
      case 'json':
        if (typeof value === 'string') {
          values[field.key] = JSON.parse(value) as MerchantReportJsonValue
        }
        break
      case 'text':
      case 'date':
      case 'enum':
        if (typeof value === 'string') values[field.key] = value
        break
    }
  }
  return { ok: true, value: values }
}

function fieldKind(schema: Record<string, MerchantReportJsonValue>): Pick<ParameterField, 'kind' | 'options'> {
  const type = string(schema.type)
  if (type === 'object' && isDateRange(schema)) return { kind: 'dateRange' }
  if (type === 'integer') return { kind: 'integer' }
  if (type === 'number') return { kind: 'number' }
  if (type === 'boolean') return { kind: 'boolean' }
  if (type === 'string' && schema.format === 'date') return { kind: 'date' }
  if (type === 'string') {
    const options = Array.isArray(schema.enum)
      ? schema.enum.filter((value): value is string => typeof value === 'string')
      : []
    return options.length > 0 ? { kind: 'enum', options } : { kind: 'text' }
  }
  return { kind: 'json' }
}

function isDateRange(schema: Record<string, MerchantReportJsonValue>): boolean {
  const properties = record(schema.properties)
  const from = record(properties?.from)
  const to = record(properties?.to)
  return from?.format === 'date' && to?.format === 'date'
}

function initialValue(field: ParameterField): ParameterFieldValue {
  if (field.kind === 'dateRange') return { from: '', to: '' }
  if (field.kind === 'boolean') return false
  return ''
}

function dateRange(value: ParameterFieldValue | undefined): { readonly from: string; readonly to: string } {
  if (typeof value !== 'object') return { from: '', to: '' }
  return { from: value.from, to: value.to }
}

function order(schema: Record<string, MerchantReportJsonValue> | undefined, fallback: number): number {
  const value = schema?.['x-order']
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function record(value: MerchantReportJsonValue | undefined): Record<string, MerchantReportJsonValue> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, MerchantReportJsonValue>
    : undefined
}

function string(value: MerchantReportJsonValue | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function stringArray(value: MerchantReportJsonValue | undefined): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}
