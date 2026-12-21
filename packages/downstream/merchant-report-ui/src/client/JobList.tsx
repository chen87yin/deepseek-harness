/** Report run history list with status filters and pagination. */

import { useCallback, type KeyboardEvent, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, Pill, Tag } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { MerchantReportJob, MerchantReportJobStatus } from '@deepseek-ai/dsh-merchant-report/types'
import type { ReportCenterCopyKey } from './locales.ts'
import type { ReportJobsSnapshot } from './report-center-model.ts'
import { formatJobTime, jobStatusKey, jobStatusTone } from './job-list.ts'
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

/** Render run status filters, rows, and page controls. */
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
  return <>
    <div className={css.jobFilters} aria-label={t('tab.jobs')}>
      {statuses.map(([value, key]) => <StatusFilter
        key={value}
        status={value}
        label={t(key)}
        active={(value === 'ALL' && status === undefined) || value === status}
        onStatusChange={onStatusChange}
      />)}
    </div>
    <table className={css.jobTable} aria-label={t('tab.jobs')}>
      <thead>
        <tr>
          <th>{t('jobs.report')}</th>
          <th>{t('jobs.createdAt')}</th>
          <th>{t('jobs.status')}</th>
        </tr>
      </thead>
      <tbody>
        {jobs.records.map(job => <JobRow
          key={job.id}
          job={job}
          t={t}
          selected={selectedJobId === job.id}
          onSelect={onSelect}
        />)}
      </tbody>
    </table>
    {jobs.phase === 'ready' && jobs.records.length === 0 && (
      <div className={css.empty} role="status">{t('list.jobsEmpty')}</div>
    )}
    {totalPages > 1 && <div className={css.pagination}>
      <Button
        variant="outline"
        size="sm"
        disabled={jobs.pageNumber <= 1}
        onClick={previous}
      >
        {t('jobs.previous')}
      </Button>
      <span className={css.muted}>{t('jobs.page')
        .replace('{page}', String(jobs.pageNumber))
        .replace('{pages}', String(totalPages))}</span>
      <Button
        variant="outline"
        size="sm"
        disabled={!hasNext}
        onClick={next}
      >
        {t('jobs.next')}
      </Button>
    </div>}
  </>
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
  return <Pill active={active} onClick={select}>{label}</Pill>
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
  const submitted = formatJobTime(
    job.createdAt,
    t('jobs.timeMissing'),
    document.documentElement.lang === '' ? undefined : document.documentElement.lang,
  )
  return <tr
    className={clsx(css.jobRow, selected && css.jobRowSelected)}
    tabIndex={0}
    aria-label={name}
    aria-expanded={selected}
    onClick={select}
    onKeyDown={keyDown}
  >
    <td>
      <span className={css.jobName}>{name}</span>
    </td>
    <td><time dateTime={job.createdAt}>{submitted}</time></td>
    <td><Tag tone={jobStatusTone(job.status)}>{t(jobStatusKey(job.status))}</Tag></td>
  </tr>
}
