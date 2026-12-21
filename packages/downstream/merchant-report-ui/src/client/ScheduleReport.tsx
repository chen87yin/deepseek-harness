/** Report-specific scheduling sheet over the existing Host Schedule service. */

import { useCallback, useMemo, useState, type ChangeEvent, type ReactNode, type SyntheticEvent } from 'react'
import {
  Button,
  Checkbox,
  IconChevronDownOutlineRegular,
  Input,
  Menu,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { MerchantReport, MerchantShop } from '@deepseek-ai/dsh-merchant-report/types'
import type { ScheduleCreateRequest } from '@deepseek-ai/dsh-schedule/client'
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
  [1, 'schedule.weekday.mon'],
  [2, 'schedule.weekday.tue'],
  [3, 'schedule.weekday.wed'],
  [4, 'schedule.weekday.thu'],
  [5, 'schedule.weekday.fri'],
  [6, 'schedule.weekday.sat'],
  [7, 'schedule.weekday.sun'],
] as const satisfies readonly (readonly [number, ReportCenterCopyKey])[]

/** Inputs for the report scheduling sheet. */
export interface ScheduleReportProps {
  /** Complete report catalog; only enabled reports can be scheduled. */
  readonly reports: readonly MerchantReport[]
  /** Complete shop catalog; only enabled shops can be selected. */
  readonly shops: readonly MerchantShop[]
  /** Selected report from the page, when it is enabled. */
  readonly initialReportId?: string | undefined
  readonly t: (key: ReportCenterCopyKey) => string
  readonly onSubmit: (request: ScheduleCreateRequest) => Promise<ReportScheduleOutcome>
  readonly onCancel: () => void
  readonly onCreated?: (() => void) | undefined
}

/** Render report, one-shop, parameter, and recurrence controls for one scheduled report. */
export function ScheduleReport({
  reports,
  shops,
  initialReportId,
  t,
  onSubmit,
  onCancel,
  onCreated,
}: ScheduleReportProps): ReactNode {
  const enabledReports = useMemo(() => reports.filter(report => report.selected), [reports])
  const initialReport = enabledReports.find(report => report.id === initialReportId)
  const [selectedReportId, setSelectedReportId] = useState<string | undefined>(initialReport?.id)
  const [selectedShopId, setSelectedShopId] = useState<string>()
  const report = enabledReports.find(item => item.id === selectedReportId)
  const fields = useMemo(() => report === undefined ? [] : parameterFields(report.parameterSchema), [report])
  const [values, setValues] = useState<ParameterFormState>(() =>
    initialReport === undefined ? {} : initialParameterState(parameterFields(initialReport.parameterSchema)))
  const [errors, setErrors] = useState<Readonly<Record<string, ParameterErrorKey>>>({})
  const [reportError, setReportError] = useState(false)
  const [shopError, setShopError] = useState(false)
  const [frequency, setFrequency] = useState<ReportScheduleFrequency>('daily')
  const [frequencyOpen, setFrequencyOpen] = useState(false)
  const [time, setTime] = useState('09:00')
  const [weekdays, setWeekdays] = useState<readonly number[]>([1])
  const [scheduleError, setScheduleError] = useState<string>()
  const [submitError, setSubmitError] = useState<string>()
  const [submitting, setSubmitting] = useState(false)
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone

  const resetResult = useCallback((): void => {
    setErrors({})
    setReportError(false)
    setShopError(false)
    setScheduleError(undefined)
    setSubmitError(undefined)
  }, [])

  const selectReport = useCallback((id: string): void => {
    const next = enabledReports.find(item => item.id === id)
    setSelectedReportId(id)
    setValues(next === undefined ? {} : initialParameterState(parameterFields(next.parameterSchema)))
    resetResult()
  }, [enabledReports, resetResult])

  const selectShop = useCallback((id: string): void => {
    setSelectedShopId(id)
    resetResult()
  }, [resetResult])

  const changeParameter = useCallback((key: string, value: ParameterFormState[string]): void => {
    setValues(current => ({ ...current, [key]: value }))
    resetResult()
  }, [resetResult])

  const changeTime = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    setTime(event.target.value)
    resetResult()
  }, [resetResult])

  const selectFrequency = useCallback((value: string): void => {
    setFrequency(value === 'weekly' ? 'weekly' : 'daily')
    setFrequencyOpen(false)
    resetResult()
  }, [resetResult])
  const closeFrequency = useCallback((): void => { setFrequencyOpen(false) }, [])
  const toggleFrequency = useCallback((): void => { setFrequencyOpen(current => !current) }, [])

  const changeWeekday = useCallback((day: number, checked: boolean): void => {
    setWeekdays(current => checked
      ? [...new Set([...current, day])].sort((left, right) => left - right)
      : current.filter(value => value !== day))
    resetResult()
  }, [resetResult])

  const submit = useCallback((event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (submitting) return
    const built = report === undefined ? undefined : buildParameterValues(fields, values)
    const invalidTime = !validScheduleTime(time)
    const missingWeekday = frequency === 'weekly' && weekdays.length === 0
    setReportError(report === undefined)
    setShopError(selectedShopId === undefined)
    if (built !== undefined && !built.ok) setErrors(built.errors)
    setScheduleError(invalidTime ? 'time' : missingWeekday ? 'weekday' : undefined)
    if (report === undefined || selectedShopId === undefined || built === undefined || !built.ok || invalidTime || missingWeekday) {
      return
    }
    const shop = shops.find(item => item.id === selectedShopId && item.status === 'ENABLED')
    if (shop === undefined) {
      setShopError(true)
      return
    }
    const request = buildScheduledReportRequest({
      report,
      shop,
      parameters: built.value,
      timing: { frequency, time, weekdays, timeZone },
      title: `${t('schedule.taskTitle')} · ${report.name} · ${shop.name}`,
    })
    setSubmitting(true)
    setSubmitError(undefined)
    void onSubmit(request).then((result) => {
      if (result.ok) {
        onCreated?.()
        return
      }
      setSubmitError(result.message)
    }).finally(() => { setSubmitting(false) })
  }, [
    fields, frequency, onCreated, onSubmit, report, selectedShopId, shops, submitting, t, time, timeZone, values, weekdays,
  ])

  const frequencyLabel = t(frequency === 'daily' ? 'schedule.daily' : 'schedule.weekly')
  const selectedShop = shops.find(shop => shop.id === selectedShopId)
  const timingText = frequency === 'daily'
    ? `${frequencyLabel} ${time}`
    : `${frequencyLabel} ${weekdays.map(day => t(weekdayKey(day))).join(t('schedule.weekdaySeparator'))} ${time}`
  const summaryParts = [
    ...report === undefined ? [] : [report.name],
    ...selectedShop === undefined ? [] : [selectedShop.name],
    timingText,
    timeZone,
  ]

  return (
    <aside className={css.detail} aria-label={t('schedule.title')}>
      <div className={css.detailHeader}>
        <div className={css.detailTitleGroup}>
          <h2>{t('schedule.title')}</h2>
          <p>{t('schedule.description')}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={onCancel}>{t('form.cancel')}</Button>
      </div>

      <form className={css.form} onSubmit={submit}>
        <fieldset className={css.fieldGroup} disabled={submitting}>
          <legend className={css.sectionLabel}>{t('schedule.report')}</legend>
          <div className={css.reportChoiceList}>
            {enabledReports.map(item => <label
              key={item.id}
              className={item.id === selectedReportId
                ? `${css.reportChoice} ${css.shopOptionSelected}`
                : css.reportChoice}
            >
              <input
                className={css.shopRadio}
                type="radio"
                name="scheduled-report"
                value={item.id}
                aria-label={item.name}
                checked={item.id === selectedReportId}
                onChange={() => { selectReport(item.id) }}
              />
              <span className={css.reportChoiceText}>
                <span className={css.reportChoiceName}>{item.name}</span>
                {item.description !== undefined && <span className={css.reportChoiceDescription}>{item.description}</span>}
              </span>
            </label>)}
          </div>
          {reportError && <span className={css.fieldError}>{t('schedule.selectReport')}</span>}
          {enabledReports.length === 0 && <span className={css.muted}>{t('schedule.noReports')}</span>}
        </fieldset>

        <fieldset className={css.fieldGroup} disabled={submitting}>
          <legend className={css.sectionLabel}>{t('form.shops')}</legend>
          <div className={css.shopList}>
            {shops.map((shop) => {
              const enabled = shop.status === 'ENABLED'
              return <label
                key={shop.id}
                className={shop.id === selectedShopId
                  ? `${css.shopOption} ${css.shopOptionSelected}`
                  : enabled ? css.shopOption : `${css.shopOption} ${css.shopOptionDisabled}`}
              >
                <input
                  className={css.shopRadio}
                  type="radio"
                  name="scheduled-shop"
                  value={shop.id}
                  aria-label={shop.name}
                  checked={shop.id === selectedShopId}
                  disabled={!enabled}
                  onChange={() => { selectShop(shop.id) }}
                />
                <span className={css.shopName}>{shop.name}</span>
                <span className={css.shopStatus} data-enabled={enabled || undefined}>
                  {t(enabled ? 'form.shopAvailable' : 'form.shopUnavailable')}
                </span>
              </label>
            })}
          </div>
          {shopError && <span className={css.fieldError}>{t('form.selectShop')}</span>}
        </fieldset>

        <fieldset className={css.fieldGroup} disabled={submitting || report === undefined}>
          <legend className={css.sectionLabel}>{t('form.parameters')}</legend>
          <ReportParameterFields
            fields={fields}
            values={values}
            errors={errors}
            t={t}
            onChange={changeParameter}
          />
        </fieldset>

        <fieldset className={css.fieldGroup} disabled={submitting}>
          <legend className={css.sectionLabel}>{t('schedule.timing')}</legend>
          <div className={css.scheduleTiming}>
            <Menu
              open={frequencyOpen}
              onClose={closeFrequency}
              items={[
                { id: 'daily', label: t('schedule.daily') },
                { id: 'weekly', label: t('schedule.weekly') },
              ]}
              onSelect={selectFrequency}
              anchor={<Button
                variant="outline"
                className={css.scheduleSelect}
                aria-label={t('schedule.frequency')}
                aria-haspopup="listbox"
                aria-expanded={frequencyOpen}
                onClick={toggleFrequency}
              >
                <span>{frequencyLabel}</span>
                <IconChevronDownOutlineRegular size={12} />
              </Button>}
            />
            {frequency === 'weekly' && <div className={css.weekdayList} role="group" aria-label={t('schedule.weekdays')}>
              {WEEKDAYS.map(([day, key]) => <WeekdayChoice
                key={day}
                day={day}
                label={t(key)}
                checked={weekdays.includes(day)}
                disabled={submitting}
                onToggle={changeWeekday}
              />)}
            </div>}
            <label className={css.scheduleField}>
              <span className={css.fieldLabel}>{t('schedule.time')}</span>
              <Input
                type="time"
                aria-label={t('schedule.time')}
                value={time}
                onChange={changeTime}
              />
            </label>
            <span className={css.muted}>{t('schedule.timeZone')}: {timeZone}</span>
          </div>
          {scheduleError !== undefined && <span className={css.fieldError}>
            {t(scheduleError === 'weekday' ? 'schedule.selectWeekday' : 'schedule.invalidTime')}
          </span>}
        </fieldset>

        <div className={css.generationSummary} role="status" aria-label={t('schedule.summaryTitle')}>
          <strong>{t('schedule.summaryTitle')}</strong>
          <span>{summaryParts.join(' · ')}</span>
          <span>{t('schedule.targetHint')}</span>
        </div>

        {submitError !== undefined && <div className={css.error} role="alert">{submitError}</div>}

        <div className={css.formActions}>
          <Button variant="outline" onClick={onCancel} disabled={submitting}>{t('form.cancel')}</Button>
          <Button variant="primary" type="submit" disabled={submitting}>
            {t(submitting ? 'schedule.saving' : 'schedule.save')}
          </Button>
        </div>
      </form>
    </aside>
  )
}

function WeekdayChoice({ day, label, checked, disabled, onToggle }: {
  readonly day: number
  readonly label: string
  readonly checked: boolean
  readonly disabled: boolean
  readonly onToggle: (day: number, checked: boolean) => void
}): ReactNode {
  const change = useCallback((next: boolean): void => { onToggle(day, next) }, [day, onToggle])
  return <Checkbox label={label} checked={checked} disabled={disabled} onChange={change} />
}

function weekdayKey(day: number): ReportCenterCopyKey {
  const entry = WEEKDAYS.find(([value]) => value === day)
  return entry?.[1] ?? 'schedule.weekday.mon'
}
