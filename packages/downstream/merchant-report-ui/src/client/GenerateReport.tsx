/** Report generation sheet with schema-driven fields and stable request retries. */

import {
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
  type Ref,
  type SyntheticEvent,
} from 'react'
import clsx from 'clsx'
import {
  Button,
  Checkbox,
  IconChevronDownOutlineRegular,
  IconCloseOutlineRegular,
  IconCopyOutlineRegular,
  IconPaperPlaneOutlineRegular,
  Input,
  Menu,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import type {
  MerchantReport,
  MerchantReportJsonObject,
  MerchantReportSubmit,
  MerchantShop,
} from '@deepseek-ai/dsh-merchant-report/types'
import { formatCopy, parameterFormSummaryValue } from './copy.ts'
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

/** Submit result shown by the generation sheet. */
export type GenerateReportOutcome =
  | { readonly ok: true; readonly taskId: string }
  | { readonly ok: false; readonly message: string }

/** Inputs for the report generation sheet. */
export interface GenerateReportProps {
  readonly report: MerchantReport
  readonly shops: readonly MerchantShop[]
  readonly t: (key: ReportCenterCopyKey) => string
  readonly onSubmit: (request: MerchantReportSubmit) => Promise<GenerateReportOutcome>
  readonly onCancel: () => void
  readonly onSubmitted?: ((taskId: string) => void) | undefined
  readonly createRequestId?: (() => string) | undefined
}

/**
 * Render one report's shop and parameter form.
 * @param props - report, shops, localized copy, and submission actions.
 * @returns the generation sheet.
 */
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
  const shopsStepId = useId()
  const parametersStepId = useId()
  const firstEnabledShopRef = useRef<HTMLInputElement>(null)
  const firstEnabledShopId = shops.find(shop => shop.status === 'ENABLED')?.id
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
    const enabledShop = selectedShopId === undefined
      ? undefined
      : shops.find(shop => shop.id === selectedShopId && shop.status === 'ENABLED')
    const missingShop = enabledShop === undefined
    setShopError(missingShop)
    if (!built.ok) setErrors(built.errors)
    if (missingShop || !built.ok) {
      if (missingShop) firstEnabledShopRef.current?.focus()
      return
    }
    const nextRequestId = requestId ?? createRequestId()
    setRequestId(nextRequestId)
    setSubmitting(true)
    setSubmitError(undefined)
    void onSubmit({
      requestId: nextRequestId,
      reportId: report.id,
      shopIds: [enabledShop.id],
      parameters: built.value,
    }).then((result) => {
      if (result.ok) {
        onSubmitted?.(result.taskId)
        return
      }
      setSubmitError(result.message)
    }).finally(() => { setSubmitting(false) })
  }, [
    createRequestId,
    fields,
    onSubmitted,
    onSubmit,
    report.id,
    requestId,
    selectedShopId,
    shops,
    submitting,
    values,
  ])

  const selectedShop = shops.find(shop => shop.id === selectedShopId)
  return (
    <aside className={css.sheet} aria-label={`${t('form.title')}: ${report.name}`}>
      <header className={css.sheetHead}>
        <div>
          <div className={css.sheetEyebrow}>
            <span>{t('form.eyebrow')}</span>
            <b>{t('form.eyebrowMicro')}</b>
          </div>
          <h2 className={css.sheetTitle}>{t('form.title')}</h2>
          <p className={css.sheetDesc}>{formatCopy(t, 'form.description', { report: report.name })}</p>
        </div>
        <Tooltip label={t('form.close')} side="bottom" portal>
          <Button
            variant="ghost"
            size="sm"
            className={css.iconButton}
            aria-label={t('form.close')}
            icon={<IconCloseOutlineRegular size={16} />}
            onClick={onCancel}
          />
        </Tooltip>
      </header>

      <form className={css.form} onSubmit={submit} aria-busy={submitting || undefined}>
        <div className={clsx(css.sheetBody, css.sheetBodyForm)}>
          <section className={css.step} aria-labelledby={shopsStepId}>
            <div className={css.stepBar}>
              <span className={css.stepNo}>01</span>
              <h3 id={shopsStepId}>{t('form.step.shops')}</h3>
              <span className={css.stepHint}>{t('form.step.shopsHint')}</span>
            </div>
            {shops.length === 0
              ? <p className={css.muted}>{t('form.noShops')}</p>
              : (
                <div
                  className={clsx(css.shopList, css.shopListGrid)}
                  role="radiogroup"
                  aria-labelledby={shopsStepId}
                >
                  {shops.map(shop => (
                    <ShopOption
                      key={shop.id}
                      shop={shop}
                      group={shopGroup}
                      checked={selectedShopId === shop.id}
                      disabled={submitting}
                      inputRef={shop.id === firstEnabledShopId ? firstEnabledShopRef : undefined}
                      onSelect={selectShop}
                      t={t}
                    />
                  ))}
                </div>
              )}
            {shopError && <p className={css.error} role="alert">{t('form.selectShop')}</p>}
          </section>

          <section className={css.step} aria-labelledby={parametersStepId}>
            <div className={css.stepBar}>
              <span className={css.stepNo}>02</span>
              <h3 id={parametersStepId}>{t('form.step.parameters')}</h3>
              <span className={css.stepHint}>
                <b aria-hidden="true">*</b> {t('form.step.parametersHint')}
              </span>
            </div>
            <ReportParameterFields
              fields={fields}
              values={values}
              errors={errors}
              disabled={submitting}
              t={t}
              onChange={changeField}
            />
          </section>

          <div className={css.formNote}>
            <strong>{t('form.afterSubmitTitle')}</strong>
            <p>{t('form.afterSubmit')}</p>
          </div>

          <div className={css.summary} role="status" aria-label={t('form.summaryTitle')}>
            <div className={css.summaryHead}>
              <span><IconCopyOutlineRegular size={13} />{t('form.summaryTitle')}</span>
              <em>{t('form.summaryMicro')}</em>
            </div>
            <dl>
              <div>
                <dt>{t('form.summary.report')}</dt>
                <dd>{report.name}</dd>
              </div>
              <div>
                <dt>{t('form.summary.shop')}</dt>
                <dd className={clsx(selectedShop === undefined && css.summaryPlaceholder)}>
                  {selectedShop?.name ?? t('form.summary.shopMissing')}
                </dd>
              </div>
              {fields.map((field) => {
                const text = parameterFormSummaryValue(field, values[field.key], t)
                return (
                  <div key={field.key}>
                    <dt>{field.label}</dt>
                    <dd className={clsx(text === undefined && css.summaryPlaceholder)}>
                      {text ?? t('form.summary.parameterMissing')}
                    </dd>
                  </div>
                )
              })}
            </dl>
          </div>

          {submitError !== undefined && (
            <div className={css.errorBox} role="alert">{submitError}</div>
          )}
        </div>

        <footer className={css.sheetFoot}>
          <Button variant="outline" onClick={onCancel} disabled={submitting}>{t('form.cancel')}</Button>
          <Button
            variant="primary"
            type="submit"
            disabled={submitting}
            icon={submitting
              ? <span className={css.spinner} aria-hidden="true" />
              : <IconPaperPlaneOutlineRegular size={14} />}
          >
            {t(submitting ? 'form.submitting' : 'form.submit')}
          </Button>
        </footer>
      </form>
    </aside>
  )
}

/** Shared schema-driven report parameter controls used by immediate and scheduled generation. */
export function ReportParameterFields({ fields, values, errors, disabled = false, t, onChange }: {
  readonly fields: readonly ParameterField[]
  readonly values: ParameterFormState
  readonly errors: Readonly<Record<string, ParameterErrorKey>>
  readonly disabled?: boolean
  readonly t: (key: ReportCenterCopyKey) => string
  readonly onChange: (key: string, value: ParameterFormState[string]) => void
}): ReactNode {
  if (fields.length === 0) return <p className={css.muted}>{t('form.noParameters')}</p>
  return (
    <div className={clsx(css.fields, fields.length > 1 && css.fieldsMulti)}>
      {fields.map(field => (
        <MappedParameterInput
          key={field.key}
          field={field}
          value={values[field.key]}
          error={errors[field.key]}
          disabled={disabled}
          t={t}
          onChange={onChange}
        />
      ))}
    </div>
  )
}

function ParameterInput({ field, value, error, disabled, t, onChange }: {
  readonly field: ParameterField
  readonly value: ParameterFormState[string] | undefined
  readonly error: ParameterErrorKey | undefined
  readonly disabled: boolean
  readonly t: (key: ReportCenterCopyKey) => string
  readonly onChange: (value: ParameterFormState[string]) => void
}): ReactNode {
  const dateRange = typeof value === 'object'
    ? value
    : { from: '', to: '' }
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
    'disabled': disabled,
  } as const
  let control: ReactNode
  if (field.kind === 'dateRange') {
    control = (
      <div className={css.range}>
        <Input
          {...common}
          className={css.input ?? ''}
          aria-label={t('form.from')}
          type="date"
          value={dateRange.from}
          onChange={changeFrom}
        />
        <span className={css.rangeSeparator}>{t('form.rangeSeparator')}</span>
        <Input
          {...common}
          className={css.input ?? ''}
          aria-label={t('form.to')}
          type="date"
          value={dateRange.to}
          onChange={changeTo}
        />
      </div>
    )
  } else if (field.kind === 'boolean') {
    control = (
      <Checkbox
        label={field.label}
        checked={value === true}
        disabled={disabled}
        onChange={changeBoolean}
      />
    )
  } else if (field.kind === 'enum') {
    control = (
      <EnumInput
        field={field}
        value={typeof value === 'string' ? value : ''}
        disabled={disabled}
        onChange={onChange}
        t={t}
      />
    )
  } else if (field.kind === 'json') {
    control = (
      <textarea
        {...common}
        className={css.jsonField}
        value={typeof value === 'string' ? value : ''}
        placeholder={t('form.jsonHint')}
        onChange={changeText}
      />
    )
  } else {
    control = (
      <Input
        {...common}
        className={css.input ?? ''}
        {...scalarInputAttributes(field.kind)}
        value={typeof value === 'string' ? value : ''}
        onChange={changeText}
      />
    )
  }
  return (
    <div className={clsx(css.parameterField, error !== undefined && css.fieldInvalid)}>
      {field.kind !== 'boolean' && (
        <span className={css.fieldLabel}>
          {field.label}
          {field.required && <b aria-hidden="true"> *</b>}
        </span>
      )}
      {field.description !== undefined && <span className={css.muted}>{field.description}</span>}
      {control}
      {error !== undefined && (
        <span id={describedBy} className={css.error} role="alert">{t(errorCopyKey(error))}</span>
      )}
    </div>
  )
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
  if (error === 'invalidNumber') return 'form.invalidNumber'
  if (error === 'dateIncomplete') return 'form.dateIncomplete'
  return 'form.dateOrder'
}

function MappedParameterInput({ field, value, error, disabled, t, onChange }: {
  readonly field: ParameterField
  readonly value: ParameterFormState[string] | undefined
  readonly error: ParameterErrorKey | undefined
  readonly disabled: boolean
  readonly t: (key: ReportCenterCopyKey) => string
  readonly onChange: (key: string, value: ParameterFormState[string]) => void
}): ReactNode {
  const change = useCallback((next: ParameterFormState[string]): void => {
    onChange(field.key, next)
  }, [field.key, onChange])
  return (
    <ParameterInput
      field={field}
      value={value}
      error={error}
      disabled={disabled}
      t={t}
      onChange={change}
    />
  )
}

function ShopOption({ shop, group, checked, disabled, inputRef, onSelect, t }: {
  readonly shop: MerchantShop
  readonly group: string
  readonly checked: boolean
  readonly disabled: boolean
  readonly inputRef?: Ref<HTMLInputElement> | undefined
  readonly onSelect: (id: string) => void
  readonly t: (key: ReportCenterCopyKey) => string
}): ReactNode {
  const select = useCallback((): void => { onSelect(shop.id) }, [onSelect, shop.id])
  const enabled = shop.status === 'ENABLED'
  return (
    <label className={clsx(
      css.shop,
      checked && css.shopSelected,
      !enabled && css.shopDisabled,
    )}>
      <input
        ref={inputRef}
        className={css.shopInput}
        type="radio"
        name={group}
        value={shop.id}
        aria-label={shop.name}
        checked={checked}
        disabled={!enabled || disabled}
        onChange={select}
      />
      <span className={css.shopRadio} aria-hidden="true" />
      <span className={css.shopName}>{shop.name}</span>
      <span className={css.shopState} data-enabled={enabled || undefined}>
        {t(enabled ? 'form.shopAvailable' : 'form.shopUnavailable')}
      </span>
    </label>
  )
}

function EnumInput({ field, value, disabled, onChange, t }: {
  readonly field: ParameterField
  readonly value: string
  readonly disabled: boolean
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
  return (
    <Menu
      open={open}
      onClose={close}
      items={options.map(option => ({ id: option, label: option }))}
      onSelect={select}
      anchor={(
        <Button
          variant="outline"
          className={css.selectButton ?? ''}
          aria-label={field.label}
          aria-haspopup="listbox"
          aria-expanded={open}
          disabled={disabled}
          onClick={toggle}
        >
          <span>{value === '' ? t('form.selectOption') : value}</span>
          <IconChevronDownOutlineRegular size={12} />
        </Button>
      )}
    />
  )
}

/** Read shape used by tests to inspect generated parameter values. */
export type GenerateReportParameters = MerchantReportJsonObject
