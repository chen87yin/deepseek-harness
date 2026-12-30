/** Report-specific scheduling sheet over the existing Host Schedule service. */

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type Ref,
  type ReactNode,
  type SyntheticEvent,
} from 'react'
import clsx from 'clsx'
import {
  Button,
  IconClockOutlineRegular,
  IconCloseOutlineRegular,
  IconCopyOutlineRegular,
  Input,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { MerchantReport, MerchantShop } from '@deepseek-ai/dsh-merchant-report/types'
import type { ScheduleCreateRequest } from '@deepseek-ai/dsh-schedule/client'
import { formatCopy, parameterFormSummaryValue } from './copy.ts'
import type { ReportCenterCopyKey } from './locales.ts'
import {
  buildParameterValues,
  initialParameterState,
  parameterFields,
  type ParameterErrorKey,
  type ParameterFormState,
} from './parameter-form.ts'
import { ReportParameterFields } from './GenerateReport.tsx'
import {
  buildScheduledReportRequest,
  validScheduleTime,
  type ReportScheduleFrequency,
  type ReportScheduleOutcome,
} from './schedule-report-model.ts'
import css from './ReportCenterPage.module.css'

const WEEKDAYS = [
  [1, 'schedule.weekday.mon', 'schedule.weekdayShort.mon'],
  [2, 'schedule.weekday.tue', 'schedule.weekdayShort.tue'],
  [3, 'schedule.weekday.wed', 'schedule.weekdayShort.wed'],
  [4, 'schedule.weekday.thu', 'schedule.weekdayShort.thu'],
  [5, 'schedule.weekday.fri', 'schedule.weekdayShort.fri'],
  [6, 'schedule.weekday.sat', 'schedule.weekdayShort.sat'],
  [7, 'schedule.weekday.sun', 'schedule.weekdayShort.sun'],
] as const satisfies readonly (readonly [number, ReportCenterCopyKey, ReportCenterCopyKey])[]

interface ScheduleParameterState {
  readonly reportId: string | undefined
  readonly values: ParameterFormState
  readonly errors: Readonly<Record<string, ParameterErrorKey>>
}

/** Inputs for the report scheduling sheet. */
export interface ScheduleReportProps {
  /** Selected enabled report, or undefined when the catalog has no enabled report. */
  readonly report?: MerchantReport | undefined
  /** Complete shop catalog; only enabled shops can be selected. */
  readonly shops: readonly MerchantShop[]
  readonly t: (key: ReportCenterCopyKey) => string
  readonly onSubmit: (request: ScheduleCreateRequest) => Promise<ReportScheduleOutcome>
  readonly onCancel: () => void
  readonly onCreated?: (() => void) | undefined
}

/**
 * Render shop, parameter, and recurrence controls for one scheduled report.
 * @param props - selected report, shops, localized copy, and save actions.
 * @returns the scheduling sheet.
 */
export function ScheduleReport({
  report,
  shops,
  t,
  onSubmit,
  onCancel,
  onCreated,
}: ScheduleReportProps): ReactNode {
  const fields = useMemo(
    () => report === undefined ? [] : parameterFields(report.parameterSchema),
    [report],
  )
  const shopGroup = useId()
  const frequencyName = useId()
  const frequencyLabelId = useId()
  const shopsStepId = useId()
  const parametersStepId = useId()
  const timingStepId = useId()
  const firstEnabledShopRef = useRef<HTMLInputElement>(null)
  const timeRef = useRef<HTMLInputElement>(null)
  const firstWeekdayRef = useRef<HTMLInputElement>(null)
  const firstEnabledShopId = shops.find(shop => shop.status === 'ENABLED')?.id
  const [selectedShopId, setSelectedShopId] = useState<string>()
  const [parameterState, setParameterState] = useState<ScheduleParameterState>(() => ({
    reportId: report?.id,
    values: initialParameterState(fields),
    errors: {},
  }))
  const activeParameterState: ScheduleParameterState = parameterState.reportId === report?.id
    ? parameterState
    : { reportId: report?.id, values: initialParameterState(fields), errors: {} }
  const values = activeParameterState.values
  const errors = activeParameterState.errors
  const [frequency, setFrequency] = useState<ReportScheduleFrequency>('weekly')
  const [time, setTime] = useState('09:00')
  const [weekdays, setWeekdays] = useState<readonly number[]>([1])
  const [shopError, setShopError] = useState(false)
  const [timeError, setTimeError] = useState(false)
  const [weekdayError, setWeekdayError] = useState(false)
  const [submitError, setSubmitError] = useState<string>()
  const [submitting, setSubmitting] = useState(false)
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

  useEffect(() => {
    if (parameterState.reportId === report?.id) return
    setParameterState({ reportId: report?.id, values: initialParameterState(fields), errors: {} })
  }, [fields, parameterState.reportId, report?.id])

  const clearSubmitError = useCallback((): void => {
    setSubmitError(undefined)
  }, [])

  const selectShop = useCallback((id: string): void => {
    setSelectedShopId(id)
    setShopError(false)
    clearSubmitError()
  }, [clearSubmitError])

  const changeParameter = useCallback((key: string, value: ParameterFormState[string]): void => {
    setParameterState((current) => {
      const base = current.reportId === report?.id
        ? current
        : { reportId: report?.id, values: initialParameterState(fields), errors: {} }
      return {
        reportId: base.reportId,
        values: { ...base.values, [key]: value },
        errors: {},
      }
    })
    clearSubmitError()
  }, [clearSubmitError, fields, report?.id])

  const changeTime = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    setTime(event.target.value)
    setTimeError(false)
    clearSubmitError()
  }, [clearSubmitError])

  const selectFrequency = useCallback((value: ReportScheduleFrequency): void => {
    setFrequency(value)
    setWeekdayError(false)
    clearSubmitError()
  }, [clearSubmitError])

  const changeWeekday = useCallback((day: number, checked: boolean): void => {
    setWeekdays(current => checked
      ? [...new Set([...current, day])].sort((left, right) => left - right)
      : current.filter(value => value !== day))
    setWeekdayError(false)
    clearSubmitError()
  }, [clearSubmitError])

  const submit = useCallback((event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (submitting || report === undefined) return
    const built = buildParameterValues(fields, values)
    const enabledShop = selectedShopId === undefined
      ? undefined
      : shops.find(shop => shop.id === selectedShopId && shop.status === 'ENABLED')
    const missingShop = enabledShop === undefined
    const invalidTime = !validScheduleTime(time)
    const missingWeekday = frequency === 'weekly' && weekdays.length === 0
    setShopError(missingShop)
    setTimeError(invalidTime)
    setWeekdayError(missingWeekday)
    if (!built.ok) {
      setParameterState({ reportId: report.id, values: { ...values }, errors: built.errors })
    }
    if (missingShop || !built.ok || invalidTime || missingWeekday) {
      if (missingShop) firstEnabledShopRef.current?.focus()
      else if (invalidTime) timeRef.current?.focus()
      else if (missingWeekday) firstWeekdayRef.current?.focus()
      return
    }
    const request = buildScheduledReportRequest({
      report,
      shop: enabledShop,
      parameters: built.value,
      timing: { frequency, time, weekdays, timeZone },
      title: `${t('schedule.taskTitle')} · ${report.name} · ${enabledShop.name}`,
    })
    setSubmitting(true)
    clearSubmitError()
    void onSubmit(request).then((result) => {
      if (result.ok) {
        onCreated?.()
        return
      }
      setSubmitError(result.message)
    }).finally(() => { setSubmitting(false) })
  }, [
    clearSubmitError,
    fields,
    frequency,
    onCreated,
    onSubmit,
    report,
    selectedShopId,
    shops,
    submitting,
    t,
    time,
    timeZone,
    values,
    weekdays,
  ])

  const selectedShop = shops.find(shop => shop.id === selectedShopId)
  const parameterSummary = fields.map((field) => {
    const value = parameterFormSummaryValue(field, values[field.key], t)
    return formatCopy(t, 'schedule.parameterPair', {
      label: field.label,
      value: value ?? t('form.summary.parameterMissing'),
    })
  }).join(t('schedule.parameterSeparator'))
  const weekdayText = [...weekdays]
    .sort((left, right) => left - right)
    .map(day => t(weekdayKey(day)))
    .join(t('schedule.weekdaySeparator'))
  const executionText = frequency === 'daily'
    ? formatCopy(t, 'schedule.summaryDaily', { time, timeZone })
    : formatCopy(t, 'schedule.summaryWeekly', {
      days: weekdayText === '' ? t('schedule.weekdayMissing') : weekdayText,
      time,
      timeZone,
    })

  return (
    <aside className={clsx(css.sheet, css.sheetSchedule)} aria-label={t('schedule.title')}>
      <header className={css.sheetHead}>
        <div>
          <div className={css.sheetEyebrow}>
            <span>{t('schedule.eyebrow')}</span>
            <b>{t('schedule.eyebrowMicro')}</b>
          </div>
          <h2 className={css.sheetTitle}>{t('schedule.title')}</h2>
          <p className={css.sheetDesc}>
            {report === undefined
              ? t('schedule.descriptionEmpty')
              : formatCopy(t, 'schedule.description', { report: report.name })}
          </p>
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

      {report === undefined
        ? (
          <>
            <div className={css.sheetBody}>
              <p className={css.emptyDetails}>{t('schedule.noReports')}</p>
            </div>
            <footer className={css.sheetFoot}>
              <Button variant="outline" onClick={onCancel}>{t('form.cancel')}</Button>
            </footer>
          </>
        )
        : (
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
                  onChange={changeParameter}
                />
              </section>

              <section className={css.step} aria-labelledby={timingStepId}>
                <div className={css.stepBar}>
                  <span className={css.stepNo}>03</span>
                  <h3 id={timingStepId}>{t('schedule.timing')}</h3>
                  <span className={css.stepHint}>{t('schedule.step.timingHint')}</span>
                </div>
                <div className={css.timingGrid}>
                  <div className={css.parameterField}>
                    <span className={css.fieldLabel} id={frequencyLabelId}>{t('schedule.frequency')}</span>
                    <div className={css.segmented} role="radiogroup" aria-labelledby={frequencyLabelId}>
                      {(['daily', 'weekly'] as const).map(value => (
                        <label key={value} className={css.segmentedChoice}>
                          <input
                            className={css.segmentedInput}
                            type="radio"
                            name={frequencyName}
                            value={value}
                            checked={frequency === value}
                            disabled={submitting}
                            onChange={() => { selectFrequency(value) }}
                          />
                          <span className={css.segmentedOption}>
                            {t(value === 'daily' ? 'schedule.daily' : 'schedule.weekly')}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className={css.parameterField}>
                    <span className={css.fieldLabel}>
                      {t('schedule.time')}
                      <b aria-hidden="true"> *</b>
                    </span>
                    <Input
                      ref={timeRef}
                      className={css.input ?? ''}
                      type="time"
                      step={60}
                      aria-label={t('schedule.time')}
                      value={time}
                      disabled={submitting}
                      onChange={changeTime}
                    />
                    {timeError && <p className={css.error} role="alert">{t('schedule.invalidTime')}</p>}
                  </div>
                </div>
                {frequency === 'weekly' && (
                  <div className={css.weekdayField}>
                    <span className={css.fieldLabel}>
                      {t('schedule.weekdays')}
                      <b aria-hidden="true"> *</b>
                    </span>
                    <div className={css.weekdays} role="group" aria-label={t('schedule.weekdays')}>
                      {WEEKDAYS.map(([day, fullKey, shortKey]) => (
                        <label key={day} className={css.weekday}>
                          <input
                            ref={day === 1 ? firstWeekdayRef : undefined}
                            className={css.weekdayInput}
                            type="checkbox"
                            aria-label={t(fullKey)}
                            checked={weekdays.includes(day)}
                            disabled={submitting}
                            onChange={(event) => { changeWeekday(day, event.target.checked) }}
                          />
                          <span className={css.weekdayBox}>{t(shortKey)}</span>
                        </label>
                      ))}
                    </div>
                    {weekdayError && <p className={css.error} role="alert">{t('schedule.selectWeekday')}</p>}
                  </div>
                )}
                <div className={css.tzLine}>
                  <IconClockOutlineRegular size={14} />
                  <span>{t('schedule.timeZone')}</span>
                  <strong>{timeZone}</strong>
                  <em>{t('schedule.timeZoneSystem')}</em>
                </div>
              </section>

              <div className={css.summary} role="status" aria-label={t('schedule.summaryTitle')}>
                <div className={css.summaryHead}>
                  <span><IconCopyOutlineRegular size={13} />{t('schedule.summaryTitle')}</span>
                  <em>{t('schedule.summaryMicro')}</em>
                </div>
                <dl>
                  <div>
                    <dt>{t('schedule.summary.shop')}</dt>
                    <dd className={clsx(selectedShop === undefined && css.summaryPlaceholder)}>
                      {selectedShop?.name ?? t('form.summary.shopMissing')}
                    </dd>
                  </div>
                  <div>
                    <dt>{t('schedule.summary.parameters')}</dt>
                    <dd>{parameterSummary === '' ? t('form.noParameters') : parameterSummary}</dd>
                  </div>
                  <div>
                    <dt>{t('schedule.summary.execution')}</dt>
                    <dd>{executionText}</dd>
                  </div>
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
                  : <IconClockOutlineRegular size={14} />}
              >
                {t(submitting ? 'schedule.saving' : 'schedule.save')}
              </Button>
            </footer>
          </form>
        )}
    </aside>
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

function weekdayKey(day: number): ReportCenterCopyKey {
  const entry = WEEKDAYS.find(([value]) => value === day)
  return entry?.[1] ?? 'schedule.weekday.mon'
}
