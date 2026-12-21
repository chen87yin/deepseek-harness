/** Report catalog and run-history page registered into the main panel. */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import clsx from 'clsx'
import {
  Button,
  Checkbox,
  IconChevronDownOutlineRegular,
  IconClockOutlineRegular,
  IconPlusOutlineRegular,
  IconRefreshOutlineRegular,
  Input,
  Menu,
  MenuItemButton,
  ReferenceIconRegular,
  Tag,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { MerchantReportArtifact, MerchantReportSubmit } from '@deepseek-ai/dsh-merchant-report/types'
import type { MerchantReportJobDetail, MerchantReportJobStatus } from '@deepseek-ai/dsh-merchant-report/types'
import type { ScheduleCreateRequest } from '@deepseek-ai/dsh-schedule/client'
import type { ReportCenterCopyKey } from './locales.ts'
import type {
  ReportCatalogSnapshot,
  ReportJobLoadResult,
  ReportJobsSnapshot,
  ReportShopsSnapshot,
} from './report-center-model.ts'
import { ReportDetail } from './ReportDetail.tsx'
import { GenerateReport, type GenerateReportOutcome } from './GenerateReport.tsx'
import { ScheduleReport } from './ScheduleReport.tsx'
import type { ReportScheduleOutcome } from './schedule-report-model.ts'
import { JobDetail } from './JobDetail.tsx'
import { JobList } from './JobList.tsx'
import css from './ReportCenterPage.module.css'

/** Injected data and commands for the report center page. */
export interface ReportCenterInjected {
  readonly hooks: {
    readonly catalog: HostObservable<ReportCatalogSnapshot>
    readonly jobs: HostObservable<ReportJobsSnapshot>
    readonly shops: HostObservable<ReportShopsSnapshot>
  }
  readonly onRefresh: () => Promise<void>
  readonly onEnter: () => Promise<void>
  readonly onSelectReport: (id: string) => void
  readonly onSelectJob: (id: string) => void
  readonly onToggleUsed: (id: string, selected: boolean) => Promise<void>
  readonly onCloseDetail: () => void
  readonly onSubmit: (request: MerchantReportSubmit) => Promise<GenerateReportOutcome>
  readonly onSubmitted: (taskId: string) => void
  readonly onLoadJobs: (request: {
    readonly status?: MerchantReportJobStatus
    readonly pageNumber?: number
    readonly pageSize?: number
  }) => Promise<void>
  readonly onLoadJob: (id: string) => Promise<ReportJobLoadResult>
  readonly onRetryJob: (job: MerchantReportJobDetail) => void
  readonly onDownload: (url: string) => void
  readonly onAddToConversation: (jobId: string, artifact: MerchantReportArtifact) => Promise<boolean>
  readonly onCreateByChat: () => void
  readonly onCreateSchedule: (request: ScheduleCreateRequest) => Promise<ReportScheduleOutcome>
}

/** Plain view inputs shared by the slot wrapper and component tests. */
export interface ReportCenterViewProps {
  readonly t: (key: ReportCenterCopyKey) => string
  readonly snapshot: ReportCatalogSnapshot
  readonly jobs: ReportJobsSnapshot
  readonly selectedReportId?: string | undefined
  readonly selectedJobId?: string | undefined
  readonly onRefresh: () => Promise<void>
  readonly onEnter: () => Promise<void>
  readonly onSelectReport: (id: string) => void
  readonly onSelectJob: (id: string) => void
  readonly onToggleUsed: (id: string, selected: boolean) => void
  readonly onCloseDetail: () => void
  readonly shops: ReportShopsSnapshot
  readonly onStartGenerate: (id: string) => void
  readonly onCancelGenerate: () => void
  readonly onSubmit: (request: MerchantReportSubmit) => Promise<GenerateReportOutcome>
  readonly onSubmitted: (taskId: string) => void
  readonly onLoadJobs: ReportCenterInjected['onLoadJobs']
  readonly onRetryJobDetail: (id: string) => void
  readonly onRetryJob: ReportCenterInjected['onRetryJob']
  readonly onDownload: ReportCenterInjected['onDownload']
  readonly onAddToConversation: ReportCenterInjected['onAddToConversation']
  readonly onCreateByChat: () => void
  readonly onCreateSchedule: ReportCenterInjected['onCreateSchedule']
  readonly jobDetail?: MerchantReportJobDetail | undefined
  readonly jobDetailLoading?: boolean | undefined
  readonly jobDetailError?: string | undefined
  readonly pendingReportId?: string | undefined
  readonly generatingReportId?: string | undefined
}

/** Slot-bound report center page. */
export type ReportCenterPageProps = PropsRuntime<'main'>
  & InjectFace<ReportCenterInjected>
  & PropsLocale<'reportCenter'>

type View = 'reports' | 'jobs'

function ReportRow({ report, selected, t, onSelect }: {
  readonly report: ReportCenterViewProps['snapshot']['reports'][number]
  readonly selected: boolean
  readonly t: (key: ReportCenterCopyKey) => string
  readonly onSelect: (id: string) => void
}): ReactNode {
  const select = useCallback((): void => { onSelect(report.id) }, [onSelect, report.id])
  return <li>
    <Button
      variant="ghost"
      className={clsx(css.reportRow, selected && css.selected)}
      aria-label={report.name}
      aria-expanded={selected}
      onClick={select}
    >
      <span className={css.rowText}>
        <span className={css.rowTitle}>{report.name}</span>
        {report.description !== undefined && <span className={css.rowDescription}>{report.description}</span>}
      </span>
      <Tag tone={report.selected ? 'success' : 'neutral'}>
        {t(report.selected ? 'status.used' : 'status.unused')}
      </Tag>
    </Button>
  </li>
}

/** Render the report catalog and run-history views. */
export function ReportCenterView({
  t,
  snapshot,
  jobs,
  selectedReportId,
  selectedJobId,
  onRefresh,
  onEnter,
  onSelectReport,
  onSelectJob,
  onToggleUsed,
  onCloseDetail,
  shops,
  onStartGenerate,
  onCancelGenerate,
  onSubmit,
  onSubmitted,
  onLoadJobs,
  onRetryJobDetail,
  onRetryJob,
  onDownload,
  onAddToConversation,
  onCreateByChat,
  onCreateSchedule,
  jobDetail,
  jobDetailLoading = false,
  jobDetailError,
  pendingReportId,
  generatingReportId,
}: ReportCenterViewProps): ReactNode {
  const [view, setView] = useState<View>('reports')
  const [search, setSearch] = useState('')
  const [usedOnly, setUsedOnly] = useState(false)
  const [jobStatus, setJobStatus] = useState<MerchantReportJobStatus>()
  const [createMenuOpen, setCreateMenuOpen] = useState(false)
  const [scheduling, setScheduling] = useState(false)
  const entered = useRef(false)
  useEffect(() => {
    if (entered.current) return
    entered.current = true
    void onEnter()
  }, [onEnter])
  const searchChanged = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    setSearch(event.target.value)
  }, [])
  const closeCreateMenu = useCallback((): void => { setCreateMenuOpen(false) }, [])
  const toggleCreateMenu = useCallback((): void => {
    setCreateMenuOpen(current => !current)
  }, [])
  const createFromChat = useCallback((): void => {
    setCreateMenuOpen(false)
    onCreateByChat()
  }, [onCreateByChat])
  const createFromSchedule = useCallback((): void => {
    setCreateMenuOpen(false)
    setView('reports')
    setScheduling(true)
  }, [])

  const visibleReports = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return snapshot.reports.filter((report) => {
      if (usedOnly && !report.selected) return false
      if (query === '') return true
      return report.name.toLocaleLowerCase().includes(query)
        || report.description?.toLocaleLowerCase().includes(query) === true
    })
  }, [search, snapshot.reports, usedOnly])
  const selectedReport = snapshot.reports.find(report => report.id === selectedReportId)
  const refresh = useCallback((): void => {
    if (view === 'reports') {
      void onRefresh()
    } else {
      void onLoadJobs(jobRequest(jobStatus, jobs.pageNumber, jobs.pageSize))
    }
  }, [
    jobStatus,
    jobs.pageNumber,
    jobs.pageSize,
    onLoadJobs,
    onRefresh,
    view,
  ])
  const submitted = useCallback((taskId: string): void => {
    onSubmitted(taskId)
    setView('jobs')
  }, [onSubmitted])
  const scheduled = useCallback((): void => {
    setScheduling(false)
  }, [])
  const cancelSchedule = useCallback((): void => { setScheduling(false) }, [])
  const toggleSelectedUsed = useCallback((selected: boolean): void => {
    if (selectedReport !== undefined) onToggleUsed(selectedReport.id, selected)
  }, [onToggleUsed, selectedReport])
  const generateSelected = useCallback((): void => {
    if (selectedReport !== undefined) onStartGenerate(selectedReport.id)
  }, [onStartGenerate, selectedReport])
  const changeJobStatus = useCallback((status: MerchantReportJobStatus | undefined): void => {
    setJobStatus(status)
    void onLoadJobs(jobRequest(status, 1))
  }, [onLoadJobs])
  const changeJobPage = useCallback((pageNumber: number): void => {
    void onLoadJobs(jobRequest(jobStatus, pageNumber))
  }, [jobStatus, onLoadJobs])
  const refreshJobs = useCallback((): void => {
    void onLoadJobs(jobRequest(jobStatus, jobs.pageNumber))
  }, [jobStatus, jobs.pageNumber, onLoadJobs])
  const retryJob = useCallback((): void => {
    if (jobDetail === undefined) return
    const report = snapshot.reports.find(item => item.id === jobDetail.reportId)
    if (report === undefined) return
    onRetryJob(jobDetail)
    onSelectReport(report.id)
    onStartGenerate(report.id)
    setView('reports')
  }, [jobDetail, onRetryJob, onSelectReport, onStartGenerate, snapshot.reports])
  const retrySelectedJobDetail = useCallback((): void => {
    if (selectedJobId !== undefined) onRetryJobDetail(selectedJobId)
  }, [onRetryJobDetail, selectedJobId])
  const changeView = useCallback((event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const tabs = event.currentTarget.parentElement
    const next = nextTabIndex(event.key, index)
    const nextTab = tabs?.children.item(next)
    if (!(nextTab instanceof HTMLButtonElement)) return
    nextTab.focus()
    setScheduling(false)
    setView(next === 0 ? 'reports' : 'jobs')
  }, [])

  const reportsLabel = `${t('tab.reports')} ${String(snapshot.reports.length)}`
  const jobsLabel = `${t('tab.jobs')} ${String(jobs.total)}`
  const hasDetail = view === 'reports'
    ? scheduling || selectedReport !== undefined
    : selectedJobId !== undefined
  let panel: ReactNode
  if (view === 'reports') {
    panel = <div
      id="report-center-panel-reports"
      role="tabpanel"
      aria-labelledby="report-center-tab-reports"
      className={css.panel}
    >
      <div className={css.tools}>
        <Input
          type="search"
          aria-label={t('search.label')}
          placeholder={t('search.placeholder')}
          value={search}
          onChange={searchChanged}
        />
        <Checkbox
          label={t('filter.usedOnly')}
          checked={usedOnly}
          onChange={setUsedOnly}
        />
      </div>
      <CatalogFeedback snapshot={snapshot} t={t} onRetry={onRefresh} />
      <ul className={css.reportList} aria-label={t('list.label')}>
        {visibleReports.map(report => <ReportRow
          key={report.id}
          report={report}
          selected={selectedReportId === report.id}
          t={t}
          onSelect={onSelectReport}
        />)}
      </ul>
      {snapshot.phase === 'ready' && visibleReports.length === 0 && (
        <div className={css.empty} role="status">
          {search.trim() !== '' || usedOnly ? t('list.noMatches') : t('list.empty')}
        </div>
      )}
    </div>
  } else {
    panel = <div
      id="report-center-panel-jobs"
      role="tabpanel"
      aria-labelledby="report-center-tab-jobs"
      className={css.panel}
    >
      <JobsFeedback jobs={jobs} t={t} />
      <JobList
        t={t}
        jobs={jobs}
        status={jobStatus}
        selectedJobId={selectedJobId}
        onStatusChange={changeJobStatus}
        onPageChange={changeJobPage}
        onRefresh={refreshJobs}
        onSelect={onSelectJob}
      />
    </div>
  }
  let detail: ReactNode = null
  if (view === 'jobs' && selectedJobId !== undefined) {
    detail = <JobDetail
      key={selectedJobId}
      job={jobDetail}
      shops={shops.records}
      t={t}
      loading={jobDetailLoading}
      error={jobDetailError}
      onClose={onCloseDetail}
      onRetryLoad={retrySelectedJobDetail}
      onRetry={retryJob}
      onDownload={onDownload}
      onAddToConversation={onAddToConversation}
    />
  } else if (view === 'reports' && scheduling) {
    detail = <ScheduleReport
      reports={snapshot.reports}
      shops={shops.records}
      initialReportId={selectedReport?.selected === true ? selectedReport.id : undefined}
      t={t}
      onSubmit={onCreateSchedule}
      onCancel={cancelSchedule}
      onCreated={scheduled}
    />
  } else if (view === 'reports' && selectedReport !== undefined && generatingReportId === selectedReport.id) {
    detail = <GenerateReport
      report={selectedReport}
      shops={shops.records}
      t={t}
      onSubmit={onSubmit}
      onCancel={onCancelGenerate}
      onSubmitted={submitted}
    />
  } else if (view === 'reports' && selectedReport !== undefined) {
    detail = <ReportDetail
      report={selectedReport}
      t={t}
      pending={pendingReportId === selectedReport.id}
      onToggleUsed={toggleSelectedUsed}
      onGenerate={generateSelected}
      onClose={onCloseDetail}
    />
  }

  return (
    <section className={css.page} aria-label={t('title')} data-testid="report-center-page">
      <div className={clsx(
        css.layout,
        hasDetail && css.hasDetail,
        (scheduling || generatingReportId !== undefined) && css.generating,
      )}>
        <div className={css.listPane}>
          <div className={css.content}>
            <header className={css.heading}>
              <h1>{t('title')}</h1>
              <div className={css.headingActions}>
                <Button
                  variant="outline"
                  size="sm"
                  icon={<IconRefreshOutlineRegular size={14} />}
                  onClick={refresh}
                >
                  {t('action.refresh')}
                </Button>
                <span className={css.createGroup} role="group" aria-label={t('action.create')}>
                  <Button
                    variant="primary"
                    size="sm"
                    className={css.createPrimary}
                    icon={<IconPlusOutlineRegular size={13} />}
                    onClick={createFromChat}
                  >
                    {t('action.create')}
                  </Button>
                  <Menu
                    open={createMenuOpen}
                    onClose={closeCreateMenu}
                    align="end"
                    portal
                    autoFocus
                    anchor={<Button
                      variant="primary"
                      size="sm"
                      className={css.createMore}
                      aria-label={t('create.more')}
                      aria-haspopup="menu"
                      aria-expanded={createMenuOpen}
                      onClick={toggleCreateMenu}
                      icon={<IconChevronDownOutlineRegular size={12} />}
                    />}
                  >
                    <MenuItemButton
                      icon={<ReferenceIconRegular kind="session" size={14} />}
                      onSelect={createFromChat}
                    >
                      {t('create.chat')}
                    </MenuItemButton>
                    <MenuItemButton
                      icon={<IconClockOutlineRegular size={14} />}
                      onSelect={createFromSchedule}
                    >
                      {t('create.schedule')}
                    </MenuItemButton>
                  </Menu>
                </span>
              </div>
            </header>

            <div className={css.tabs} role="tablist" aria-label={t('tabs.label')}>
              {([
                ['reports', reportsLabel, 'report-center-tab-reports', 'report-center-panel-reports'],
                ['jobs', jobsLabel, 'report-center-tab-jobs', 'report-center-panel-jobs'],
              ] as const).map(([value, label, id, panelId], index) => <button
                key={value}
                type="button"
                role="tab"
                id={id}
                aria-controls={panelId}
                aria-selected={view === value}
                tabIndex={view === value ? 0 : -1}
                className={css.tab}
                onClick={() => { setScheduling(false); setView(value) }}
                onKeyDown={(event) => { changeView(event, index) }}
              >{label}</button>)}
            </div>

            {panel}
          </div>
        </div>
        {detail}
      </div>
    </section>
  )
}

function nextTabIndex(key: string, current: number): 0 | 1 {
  if (key === 'Home') return 0
  if (key === 'End') return 1
  return current === 0 ? 1 : 0
}

/** Bind the report center model to the main-panel component. */
export function ReportCenterPage({ useCatalog, useJobs, useShops, t, ...actions }: ReportCenterPageProps): ReactNode {
  const snapshot = useCatalog(value => value)
  const jobs = useJobs(value => value)
  const shops = useShops(value => value)
  const [selectedReportId, setSelectedReportId] = useState<string | undefined>()
  const [selectedJobId, setSelectedJobId] = useState<string | undefined>()
  const [pendingReportId, setPendingReportId] = useState<string | undefined>()
  const [generatingReportId, setGeneratingReportId] = useState<string | undefined>()
  const [jobDetail, setJobDetail] = useState<MerchantReportJobDetail>()
  const [jobDetailError, setJobDetailError] = useState<string>()
  const [jobDetailLoading, setJobDetailLoading] = useState(false)
  const loadJobDetail = useCallback((id: string): void => {
    setJobDetail(undefined)
    setJobDetailError(undefined)
    setJobDetailLoading(true)
    void actions.onLoadJob(id).then((result) => {
      if (result.ok) {
        setJobDetail(result.job)
      } else {
        setJobDetailError(result.message)
      }
    }).finally(() => { setJobDetailLoading(false) })
  }, [actions])
  const retryJobDetail = useCallback((id: string): void => {
    loadJobDetail(id)
  }, [loadJobDetail])
  const selectReport = useCallback((id: string): void => {
    setSelectedJobId(undefined)
    setSelectedReportId(id)
    actions.onSelectReport(id)
  }, [actions])
  const selectJob = useCallback((id: string): void => {
    setSelectedReportId(undefined)
    setSelectedJobId(id)
    actions.onSelectJob(id)
    loadJobDetail(id)
  }, [actions, loadJobDetail])
  const toggleUsed = useCallback((id: string, selected: boolean): void => {
    setPendingReportId(id)
    void actions.onToggleUsed(id, selected).finally(() => {
      setPendingReportId(current => current === id ? undefined : current)
    })
  }, [actions])
  const closeDetail = useCallback((): void => {
    setSelectedReportId(undefined)
    setSelectedJobId(undefined)
    setGeneratingReportId(undefined)
    setJobDetail(undefined)
    setJobDetailError(undefined)
    setJobDetailLoading(false)
    actions.onCloseDetail()
  }, [actions])
  const startGenerate = useCallback((id: string): void => {
    setGeneratingReportId(id)
  }, [])
  const cancelGenerate = useCallback((): void => {
    setGeneratingReportId(undefined)
  }, [])
  const submitted = useCallback((taskId: string): void => {
    setGeneratingReportId(undefined)
    setSelectedReportId(undefined)
    setSelectedJobId(taskId)
    actions.onSubmitted(taskId)
    loadJobDetail(taskId)
  }, [actions, loadJobDetail])
  return <ReportCenterView
    snapshot={snapshot}
    jobs={jobs}
    shops={shops}
    selectedReportId={selectedReportId}
    selectedJobId={selectedJobId}
    t={t}
    onRefresh={actions.onRefresh}
    onEnter={actions.onEnter}
    onSelectReport={selectReport}
    onSelectJob={selectJob}
    onToggleUsed={toggleUsed}
    onStartGenerate={startGenerate}
    onCancelGenerate={cancelGenerate}
    onSubmit={actions.onSubmit}
    onSubmitted={submitted}
    onLoadJobs={actions.onLoadJobs}
    onRetryJobDetail={retryJobDetail}
    onRetryJob={actions.onRetryJob}
    onDownload={actions.onDownload}
    onAddToConversation={actions.onAddToConversation}
    onCreateByChat={actions.onCreateByChat}
    onCreateSchedule={actions.onCreateSchedule}
    jobDetail={jobDetail}
    jobDetailLoading={jobDetailLoading}
    jobDetailError={jobDetailError}
    onCloseDetail={closeDetail}
    pendingReportId={pendingReportId}
    generatingReportId={generatingReportId}
  />
}

function CatalogFeedback({ snapshot, t, onRetry }: {
  readonly snapshot: ReportCatalogSnapshot
  readonly t: (key: ReportCenterCopyKey) => string
  readonly onRetry: () => Promise<void>
}): ReactNode {
  const retry = useCallback((): void => { void onRetry() }, [onRetry])
  if (snapshot.phase === 'loading') {
    return <div className={css.loading} role="status" aria-label={t('list.loading')}>
      <span /><span /><span />
    </div>
  }
  if (snapshot.phase === 'error') {
    return <div className={css.error} role="alert">
      <span>{snapshot.error ?? t('error.load')}</span>
      <Button variant="outline" size="sm" onClick={retry}>
        {t('action.retry')}
      </Button>
    </div>
  }
  return null
}

function JobsFeedback({ jobs, t }: {
  readonly jobs: ReportJobsSnapshot
  readonly t: (key: ReportCenterCopyKey) => string
}): ReactNode {
  if (jobs.phase === 'loading') {
    return <div className={css.loading} role="status" aria-label={t('list.jobsLoading')}>
      <span /><span /><span />
    </div>
  }
  if (jobs.phase === 'error') {
    return <div className={css.error} role="alert">{jobs.error ?? t('error.jobs')}</div>
  }
  return null
}

function jobRequest(
  status: MerchantReportJobStatus | undefined,
  pageNumber: number,
  pageSize?: number,
): {
  readonly status?: MerchantReportJobStatus
  readonly pageNumber: number
  readonly pageSize?: number
} {
  return {
    ...(status === undefined ? {} : { status }),
    pageNumber,
    ...(pageSize === undefined ? {} : { pageSize }),
  }
}
