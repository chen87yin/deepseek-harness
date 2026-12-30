/** Report run history table with status filters and pagination. */

import { useCallback, type KeyboardEvent, type ReactNode } from 'react'
import clsx from 'clsx'
import {
  Button,
  IconChevronLeftOutlineRegular,
  IconChevronRightOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { MerchantReportJob, MerchantReportJobStatus } from '@deepseek-ai/dsh-merchant-report/types'
import { formatCopy, formatJobDurationLabel, formatReportJobTime } from './copy.ts'
import type { ReportCenterCopyKey } from './locales.ts'
import type { ReportJobsSnapshot } from './report-center-model.ts'
import { jobStatusKey, jobStatusTone } from './job-list.ts'
import css from './ReportCenterPage.module.css'

/** Inputs for the report run list. */
export interface JobListProps {
  readonly t: (key: ReportCenterCopyKey) => string
  readonly jobs: ReportJobsSnapshot
  readonly status?: MerchantReportJobStatus | undefined
  readonly selectedJobId?: string | undefined
  readonly onStatusChange: (status: MerchantReportJobStatus | undefined) => void
  readonly onPageChange: (page: number) => void
  readonly onRefresh: () => void
  readonly onSelect: (id: string) => void
}

const statuses = [
  ['ALL', 'jobs.filter.all'],
  ['QUEUED', 'status.queued'],
  ['RUNNING', 'status.running'],
  ['SUCCEEDED', 'status.succeeded'],
  ['FAILED', 'status.failed'],
  ['CANCELED', 'status.canceled'],
] as const

const toneClass = {
  warning: css.stateWarning,
  info: css.stateInfo,
  success: css.stateSuccess,
  danger: css.stateDanger,
  neutral: css.stateNeutral,
} as const

/**
 * Render run status filters, rows, and page controls.
 * @param props - run snapshot, selection, and navigation callbacks.
 * @returns the run-history list.
 */
export function JobList({
  t,
  jobs,
  status,
  selectedJobId,
  onStatusChange,
  onPageChange,
  onSelect,
}: JobListProps): ReactNode {
  const totalPages = Math.max(1, Math.ceil(jobs.total / jobs.pageSize))
  const hasNext = jobs.pageNumber < totalPages
  const previous = useCallback((): void => { onPageChange(jobs.pageNumber - 1) }, [jobs.pageNumber, onPageChange])
  const next = useCallback((): void => { onPageChange(jobs.pageNumber + 1) }, [jobs.pageNumber, onPageChange])
  const showEmpty = jobs.phase === 'ready' && jobs.records.length === 0
  const emptyText = status === undefined
    ? t('list.jobsEmpty')
    : formatCopy(t, 'list.jobsEmptyFiltered', { status: t(jobStatusKey(status)) })
  return (
    <>
      <div className={css.filters} role="group" aria-label={t('tab.jobs')}>
        {statuses.map(([value, key]) => (
          <StatusFilter
            key={value}
            status={value}
            label={t(key)}
            active={(value === 'ALL' && status === undefined) || value === status}
            onStatusChange={onStatusChange}
          />
        ))}
      </div>
      <div className={css.tableWrap}>
        <table className={css.table} aria-label={t('tab.jobs')}>
          <thead>
            <tr>
              <th>{t('jobs.report')}</th>
              <th>{t('jobs.createdAt')}</th>
              <th>{t('jobs.duration')}</th>
              <th>{t('jobs.status')}</th>
            </tr>
          </thead>
          <tbody>
            {jobs.records.map(job => (
              <JobRow
                key={job.id}
                job={job}
                t={t}
                selected={selectedJobId === job.id}
                onSelect={onSelect}
              />
            ))}
            {showEmpty && (
              <tr className={css.emptyRow}>
                <td colSpan={4}>{emptyText}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className={css.pager}>
        <div className={css.pagerInfo} aria-live="polite">
          <span>{formatCopy(t, 'jobs.total', { total: String(jobs.total) })}</span>
          <span>{formatCopy(t, 'jobs.page', {
            page: String(jobs.pageNumber),
            pages: String(totalPages),
          })}</span>
        </div>
        <div className={css.pagerButtons}>
          <Button
            variant="outline"
            size="sm"
            className={css.pagerButton}
            aria-label={t('jobs.previous')}
            icon={<IconChevronLeftOutlineRegular size={14} />}
            disabled={jobs.pageNumber <= 1}
            onClick={previous}
          />
          <Button
            variant="outline"
            size="sm"
            className={css.pagerButton}
            aria-label={t('jobs.next')}
            icon={<IconChevronRightOutlineRegular size={14} />}
            disabled={!hasNext}
            onClick={next}
          />
        </div>
      </div>
    </>
  )
}

function StatusFilter({ status, label, active, onStatusChange }: {
  readonly status: 'ALL' | MerchantReportJobStatus
  readonly label: string
  readonly active: boolean
  readonly onStatusChange: (status: MerchantReportJobStatus | undefined) => void
}): ReactNode {
  const select = useCallback((): void => {
    onStatusChange(status === 'ALL' ? undefined : status)
  }, [onStatusChange, status])
  return (
    <button
      type="button"
      className={clsx(css.pill, active && css.pillActive)}
      aria-pressed={active}
      onClick={select}
    >
      {label}
    </button>
  )
}

function JobRow({ job, t, selected, onSelect }: {
  readonly job: MerchantReportJob
  readonly t: (key: ReportCenterCopyKey) => string
  readonly selected: boolean
  readonly onSelect: (id: string) => void
}): ReactNode {
  const select = useCallback((): void => { onSelect(job.id) }, [job.id, onSelect])
  const keyDown = useCallback((event: KeyboardEvent<HTMLTableRowElement>): void => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    select()
  }, [select])
  const name = job.reportName ?? job.reportId
  const locale = document.documentElement.lang === '' ? undefined : document.documentElement.lang
  const submitted = formatReportJobTime(job.createdAt, t('jobs.timeMissing'), locale)
  const duration = formatJobDurationLabel(job.createdAt, job.finishedAt, t)
  return (
    <tr
      className={clsx(css.jobRow, selected && css.jobRowSelected)}
      tabIndex={0}
      aria-label={name}
      aria-selected={selected}
      onClick={select}
      onKeyDown={keyDown}
    >
      <td><span className={css.jobName}>{name}</span></td>
      <td><time dateTime={job.createdAt}>{submitted}</time></td>
      <td>
        <span className={clsx(css.duration, job.finishedAt === undefined && css.durationMissing)}>
          {duration}
        </span>
      </td>
      <td>
        <span className={clsx(css.state, toneClass[jobStatusTone(job.status)])}>
          {t(jobStatusKey(job.status))}
        </span>
      </td>
    </tr>
  )
}
