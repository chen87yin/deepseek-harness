/** Report generation form with schema-driven fields and stable request retries. */

import { useCallback, useId, useMemo, useState, type ChangeEvent, type ReactNode, type SyntheticEvent } from 'react'
import clsx from 'clsx'
import {
  Button,
  Checkbox,
  Input,
  Menu,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import type {
  MerchantReport,
  MerchantReportJsonObject,
  MerchantReportSubmit,
  MerchantShop,
} from '@deepseek-ai/dsh-merchant-report/types'
import type { ReportCenterCopyKey } from './locales.ts'
import {
  buildParameterValues,
  initialParameterState,
  parameterFields,
  type ParameterErrorKey,
  type ParameterField,
  type ParameterFieldKind,
  type ParameterFormState,
} from './parameter-form.ts'
import css from './ReportCenterPage.module.css'

/** Submit result shown by the generation form. */
export type GenerateReportOutcome =
  | { readonly ok: true; readonly taskId: string }
  | { readonly ok: false; readonly message: string }

/** Inputs for the report generation form. */
export interface GenerateReportProps {
  readonly report: MerchantReport
  readonly shops: readonly MerchantShop[]
  readonly t: (key: ReportCenterCopyKey) => string
  readonly onSubmit: (request: MerchantReportSubmit) => Promise<GenerateReportOutcome>
  readonly onCancel: () => void
  readonly onSubmitted?: ((taskId: string) => void) | undefined
  readonly createRequestId?: (() => string) | undefined
}

/** Render one report's shop and parameter form. */
export function GenerateReport({
  report,
  shops,
  t,
  onSubmit,
  onCancel,
  onSubmitted,
  createRequestId = randomUUID,
}: GenerateReportProps): ReactNode {
  const fields = useMemo(() => parameterFields(report.parameterSchema), [report.parameterSchema])
  const shopGroup = useId()
  const [selectedShopId, setSelectedShopId] = useState<string>()
  const [values, setValues] = useState<ParameterFormState>(() => initialParameterState(fields))
  const [errors, setErrors] = useState<Readonly<Record<string, ParameterErrorKey>>>({})
  const [shopError, setShopError] = useState(false)
  const [submitError, setSubmitError] = useState<string>()
  const [submitting, setSubmitting] = useState(false)
  const [requestId, setRequestId] = useState<string>()

  const changeField = useCallback((key: string, value: ParameterFormState[string]): void => {
    setValues(current => ({ ...current, [key]: value }))
    setErrors({})
    setSubmitError(undefined)
    setRequestId(undefined)
  }, [])

  const selectShop = useCallback((id: string): void => {
    setSelectedShopId(id)
    setShopError(false)
    setSubmitError(undefined)
    setRequestId(undefined)
  }, [])

  const submit = useCallback((event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (submitting) return
    const built = buildParameterValues(fields, values)
    if (selectedShopId === undefined) setShopError(true)
    if (!built.ok) setErrors(built.errors)
    if (selectedShopId === undefined || !built.ok) return
    const nextRequestId = requestId ?? createRequestId()
    setRequestId(nextRequestId)
    setSubmitting(true)
    setSubmitError(undefined)
    void onSubmit({
      requestId: nextRequestId,
      reportId: report.id,
      shopIds: [selectedShopId],
      parameters: built.value,
    }).then((result) => {
      if (result.ok) {
        onSubmitted?.(result.taskId)
        return
      }
      setSubmitError(result.message)
    }).finally(() => { setSubmitting(false) })
  }, [createRequestId, fields, onSubmitted, onSubmit, report.id, requestId, selectedShopId, submitting, values])

  const selectedShop = shops.find(shop => shop.id === selectedShopId)
  const summaryParts = [report.name]
  if (selectedShop !== undefined) summaryParts.push(selectedShop.name)
  for (const field of fields) {
    const value = values[field.key]
    if (field.kind !== 'dateRange' || typeof value !== 'object') continue
    if (value.from !== '' && value.to !== '') summaryParts.push(`${field.label}: ${value.from} — ${value.to}`)
  }

  return (
    <aside className={css.detail} aria-label={`${t('form.title')}: ${report.name}`}>
      <div className={css.detailHeader}>
        <div className={css.detailTitleGroup}>
          <h2>{t('form.title')}</h2>
          <p>{report.name}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={onCancel}>{t('form.cancel')}</Button>
      </div>

      <form className={css.form} onSubmit={submit}>
        <fieldset className={css.fieldGroup} disabled={submitting}>
          <legend className={css.sectionLabel}>{t('form.shops')}</legend>
          <div className={css.shopList}>
            {shops.map(shop => <ShopOption
              key={shop.id}
              shop={shop}
              group={shopGroup}
              checked={selectedShopId === shop.id}
              onSelect={selectShop}
              t={t}
            />)}
          </div>
          {shopError && <span className={css.fieldError}>{t('form.selectShop')}</span>}
        </fieldset>

        <fieldset className={css.fieldGroup} disabled={submitting}>
          <legend className={css.sectionLabel}>{t('form.parameters')}</legend>
          <ReportParameterFields
            fields={fields}
            values={values}
            errors={errors}
            t={t}
            onChange={changeField}
          />
        </fieldset>

        <div className={css.generationSummary} role="status" aria-label={t('form.summaryTitle')}>
          <strong>{t('form.summaryTitle')}</strong>
          <span>{summaryParts.join(' · ')}</span>
        </div>

        {submitError !== undefined && <div className={css.error} role="alert">{submitError}</div>}

        <div className={css.formActions}>
          <Button variant="outline" onClick={onCancel} disabled={submitting}>{t('form.cancel')}</Button>
          <Button variant="primary" type="submit" disabled={submitting}>
            {t(submitting ? 'form.submitting' : 'form.submit')}
          </Button>
        </div>
      </form>
    </aside>
  )
}

/** Shared schema-driven report parameter controls used by immediate and scheduled generation. */
export function ReportParameterFields({ fields, values, errors, t, onChange }: {
  readonly fields: readonly ParameterField[]
  readonly values: ParameterFormState
  readonly errors: Readonly<Record<string, ParameterErrorKey>>
  readonly t: (key: ReportCenterCopyKey) => string
  readonly onChange: (key: string, value: ParameterFormState[string]) => void
}): ReactNode {
  return <>{fields.map(field => (
    <MappedParameterInput
      key={field.key}
      field={field}
      value={values[field.key]}
      error={errors[field.key]}
      t={t}
      onChange={onChange}
    />
  ))}</>
}

function ParameterInput({ field, value, error, t, onChange }: {
  readonly field: ParameterField
  readonly value: ParameterFormState[string] | undefined
  readonly error: ParameterErrorKey | undefined
  readonly t: (key: ReportCenterCopyKey) => string
  readonly onChange: (value: ParameterFormState[string]) => void
}): ReactNode {
  const dateRange = typeof value === 'object' ? value : { from: '', to: '' }
  const changeFrom = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    onChange({ from: event.target.value, to: dateRange.to })
  }, [dateRange.to, onChange])
  const changeTo = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    onChange({ from: dateRange.from, to: event.target.value })
  }, [dateRange.from, onChange])
  const changeBoolean = useCallback((checked: boolean): void => {
    onChange(checked)
  }, [onChange])
  const changeText = useCallback((event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>): void => {
    onChange(event.target.value)
  }, [onChange])
  const describedBy = error === undefined ? undefined : `${field.key}-error`
  const common = {
    'aria-label': field.label,
    'aria-describedby': describedBy,
  } as const
  let control: ReactNode
  if (field.kind === 'dateRange') {
    control = <div className={css.rangeFields}>
      <Input
        {...common}
        aria-label={t('form.from')}
        type="date"
        value={dateRange.from}
        onChange={changeFrom}
      />
      <Input
        {...common}
        aria-label={t('form.to')}
        type="date"
        value={dateRange.to}
        onChange={changeTo}
      />
    </div>
  } else if (field.kind === 'boolean') {
    control = <Checkbox
      label={field.label}
      checked={value === true}
      onChange={changeBoolean}
    />
  } else if (field.kind === 'enum') {
    control = <EnumInput
      field={field}
      value={typeof value === 'string' ? value : ''}
      onChange={onChange}
      t={t}
    />
  } else if (field.kind === 'json') {
    control = <textarea
      {...common}
      className={css.jsonField}
      value={typeof value === 'string' ? value : ''}
      placeholder={t('form.jsonHint')}
      onChange={changeText}
    />
  } else {
    control = <Input
      {...common}
      {...scalarInputAttributes(field.kind)}
      value={typeof value === 'string' ? value : ''}
      onChange={changeText}
    />
  }
  return <div className={css.parameterField}>
    <span className={css.fieldLabel}>{field.label}{field.required && <span aria-hidden="true"> *</span>}</span>
    {field.description !== undefined && <span className={css.muted}>{field.description}</span>}

    {control}

    {error !== undefined && <span id={describedBy} className={css.fieldError}>{t(errorCopyKey(error))}</span>}
  </div>
}

function scalarInputAttributes(kind: ParameterFieldKind): {
  readonly type: 'date' | 'number' | 'text'
  readonly inputMode?: 'numeric' | 'decimal'
  readonly step?: number | 'any'
} {
  if (kind === 'date') return { type: 'date' }
  if (kind === 'integer') return { type: 'number', inputMode: 'numeric', step: 1 }
  if (kind === 'number') return { type: 'number', inputMode: 'decimal', step: 'any' }
  return { type: 'text' }
}

function errorCopyKey(error: ParameterErrorKey): ReportCenterCopyKey {
  if (error === 'required') return 'form.required'
  if (error === 'invalidJson') return 'form.invalidJson'
  return 'form.invalidNumber'
}

function MappedParameterInput({ field, value, error, t, onChange }: {
  readonly field: ParameterField
  readonly value: ParameterFormState[string] | undefined
  readonly error: ParameterErrorKey | undefined
  readonly t: (key: ReportCenterCopyKey) => string
  readonly onChange: (key: string, value: ParameterFormState[string]) => void
}): ReactNode {
  const change = useCallback((next: ParameterFormState[string]): void => {
    onChange(field.key, next)
  }, [field.key, onChange])
  return <ParameterInput field={field} value={value} error={error} t={t} onChange={change} />
}

function ShopOption({ shop, group, checked, onSelect, t }: {
  readonly shop: MerchantShop
  readonly group: string
  readonly checked: boolean
  readonly onSelect: (id: string) => void
  readonly t: (key: ReportCenterCopyKey) => string
}): ReactNode {
  const select = useCallback((): void => { onSelect(shop.id) }, [onSelect, shop.id])
  const enabled = shop.status === 'ENABLED'
  return <label className={clsx(
    css.shopOption,
    checked && css.shopOptionSelected,
    !enabled && css.shopOptionDisabled,
  )}>
    <input
      className={css.shopRadio}
      type="radio"
      name={group}
      value={shop.id}
      aria-label={shop.name}
      checked={checked}
      disabled={!enabled}
      onChange={select}
    />
    <span className={css.shopName}>{shop.name}</span>
    <span className={css.shopStatus} data-enabled={enabled || undefined}>
      {t(enabled ? 'form.shopAvailable' : 'form.shopUnavailable')}
    </span>
  </label>
}

function EnumInput({ field, value, onChange, t }: {
  readonly field: ParameterField
  readonly value: string
  readonly onChange: (value: string) => void
  readonly t: (key: ReportCenterCopyKey) => string
}): ReactNode {
  const [open, setOpen] = useState(false)
  const close = useCallback((): void => { setOpen(false) }, [])
  const toggle = useCallback((): void => { setOpen(current => !current) }, [])
  const select = useCallback((id: string): void => {
    setOpen(false)
    onChange(id)
  }, [onChange])
  const options = field.options ?? []
  return <Menu
    open={open}
    onClose={close}
    items={options.map(option => ({ id: option, label: option }))}
    onSelect={select}
    anchor={<Button
      variant="outline"
      aria-haspopup="listbox"
      aria-expanded={open}
      onClick={toggle}
    >
      {value === '' ? t('form.selectOption') : value}
    </Button>}
  />
}

/** Read shape used by tests to inspect generated parameter values. */
export type GenerateReportParameters = MerchantReportJsonObject
