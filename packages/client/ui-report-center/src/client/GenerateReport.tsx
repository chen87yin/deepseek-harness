/** Report generation form with schema-driven fields and stable request retries. */

import { useCallback, useMemo, useState, type ChangeEvent, type ReactNode, type SyntheticEvent } from 'react'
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
  const [shopIds, setShopIds] = useState<readonly string[]>([])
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

  const toggleShop = useCallback((id: string, checked: boolean): void => {
    setShopIds(current => checked ? [...current, id] : current.filter(item => item !== id))
    setShopError(false)
    setSubmitError(undefined)
    setRequestId(undefined)
  }, [])

  const submit = useCallback((event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (submitting) return
    const built = buildParameterValues(fields, values)
    if (shopIds.length === 0) setShopError(true)
    if (!built.ok) setErrors(built.errors)
    if (shopIds.length === 0 || !built.ok) return
    const nextRequestId = requestId ?? createRequestId()
    setRequestId(nextRequestId)
    setSubmitting(true)
    setSubmitError(undefined)
    void onSubmit({
      requestId: nextRequestId,
      reportId: report.id,
      shopIds,
      parameters: built.value,
    }).then((result) => {
      if (result.ok) {
        onSubmitted?.(result.taskId)
        return
      }
      setSubmitError(result.message)
    }).finally(() => { setSubmitting(false) })
  }, [createRequestId, fields, onSubmitted, onSubmit, report.id, requestId, shopIds, submitting, values])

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
              checked={shopIds.includes(shop.id)}
              onToggle={toggleShop}
            />)}
          </div>
          {shopError && <span className={css.fieldError}>{t('form.selectShop')}</span>}
        </fieldset>

        <fieldset className={css.fieldGroup} disabled={submitting}>
          <legend className={css.sectionLabel}>{t('form.parameters')}</legend>
          {fields.map(field => (
            <MappedParameterInput
              key={field.key}
              field={field}
              value={values[field.key]}
              error={errors[field.key]}
              t={t}
              onChange={changeField}
            />
          ))}
        </fieldset>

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

function ParameterInput({ field, value, error, t, onChange }: {
  readonly field: ParameterField
  readonly value: ParameterFormState[string] | undefined
  readonly error: ParameterErrorKey | undefined
  readonly t: (key: ReportCenterCopyKey) => string
  readonly onChange: (value: ParameterFormState[string]) => void
}): ReactNode {
  const changeFrom = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    onChange({ from: event.target.value, to: typeof value === 'object' ? value.to : '' })
  }, [onChange, value])
  const changeTo = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    onChange({ from: typeof value === 'object' ? value.from : '', to: event.target.value })
  }, [onChange, value])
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
  return <div className={css.parameterField}>
    <span className={css.fieldLabel}>{field.label}{field.required && <span aria-hidden="true"> *</span>}</span>
    {field.description !== undefined && <span className={css.muted}>{field.description}</span>}

    {field.kind === 'dateRange' ? (
      <div className={css.rangeFields}>
        <Input
          {...common}
          aria-label={t('form.from')}
          type="date"
          value={typeof value === 'object' ? value.from : ''}
          onChange={changeFrom}
        />
        <Input
          {...common}
          aria-label={t('form.to')}
          type="date"
          value={typeof value === 'object' ? value.to : ''}
          onChange={changeTo}
        />
      </div>
    ) : field.kind === 'boolean' ? (
      <Checkbox
        label={field.label}
        checked={value === true}
        onChange={changeBoolean}
      />
    ) : field.kind === 'enum' ? (
      <EnumInput field={field} value={typeof value === 'string' ? value : ''} onChange={onChange} t={t} />
    ) : field.kind === 'json' ? (
      <textarea
        {...common}
        className={css.jsonField}
        value={typeof value === 'string' ? value : ''}
        placeholder={t('form.jsonHint')}
        onChange={changeText}
      />
    ) : (
      <Input
        {...common}
        type={field.kind === 'date' ? 'date' : field.kind === 'integer' || field.kind === 'number' ? 'number' : 'text'}
        inputMode={field.kind === 'integer' ? 'numeric' : field.kind === 'number' ? 'decimal' : undefined}
        step={field.kind === 'integer' ? 1 : field.kind === 'number' ? 'any' : undefined}
        value={typeof value === 'string' ? value : ''}
        onChange={changeText}
      />
    )}

    {error !== undefined && <span id={describedBy} className={css.fieldError}>{t(
      error === 'required' ? 'form.required' : error === 'invalidJson' ? 'form.invalidJson' : 'form.invalidNumber',
    )}</span>}
  </div>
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

function ShopOption({ shop, checked, onToggle }: {
  readonly shop: MerchantShop
  readonly checked: boolean
  readonly onToggle: (id: string, checked: boolean) => void
}): ReactNode {
  const toggle = useCallback((next: boolean): void => { onToggle(shop.id, next) }, [onToggle, shop.id])
  return <Checkbox
    label={shop.name}
    checked={checked}
    disabled={shop.status !== 'ENABLED'}
    onChange={toggle}
  />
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
