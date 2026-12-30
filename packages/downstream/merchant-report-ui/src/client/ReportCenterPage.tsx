/** Report catalog, run history, generation, and scheduling page. */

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
  IconDeliverDocRegular,
  IconNewChatOutlineRegular,
  IconPlusOutlineRegular,
  IconRefreshOutlineRegular,
  IconSearchOutlineRegular,
  Input,
  Menu,
  MenuItemButton,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {
  MerchantReport,
  MerchantReportArtifact,
  MerchantReportJob,
  MerchantReportJobDetail,
  MerchantReportJobStatus,
  MerchantReportSubmit,
} from '@deepseek-ai/dsh-merchant-report/types'
import type { ScheduleCreateRequest } from '@deepseek-ai/dsh-schedule/client'
import { formatCopy } from './copy.ts'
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
  readonly onCreateByChat: (report?: MerchantReport) => void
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
  readonly onCreateByChat: (report?: MerchantReport) => void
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

function ReportRow({ report, index, selected, compact, t, onSelect, onCreateInChat }: {
  readonly report: MerchantReport
  readonly index: number
  readonly selected: boolean
  readonly compact: boolean
  readonly t: (key: ReportCenterCopyKey) => string
  readonly onSelect: (id: string) => void
  readonly onCreateInChat: (report: MerchantReport) => void
}): ReactNode {
  const select = useCallback((): void => { onSelect(report.id) }, [onSelect, report.id])
  const createInChat = useCallback((): void => { onCreateInChat(report) }, [onCreateInChat, report])
  return (
    <li className={clsx(css.report, selected && css.reportSelected)}>
      <button
        type="button"
        className={css.reportPick}
        aria-label={formatCopy(t, 'list.viewReport', { name: report.name })}
        aria-pressed={selected}
        onClick={select}
      >
        <span className={css.reportNo}>{String(index).padStart(2, '0')}</span>
        <span className={css.docIcon} aria-hidden="true">
          <IconDeliverDocRegular size={18} />
        </span>
        <span className={css.reportText}>
          <span className={css.reportTitle}>{report.name}</span>
          {report.description !== undefined && <span className={css.reportDescription}>{report.description}</span>}
        </span>
      </button>
      {!compact && (
        <div className={css.reportMeta}>
          <span className={clsx(css.tag, report.selected ? css.tagOn : css.tagOff)}>
            {t(report.selected ? 'status.used' : 'status.unused')}
          </span>
          <Button
            variant="outline"
            size="sm"
            className={css.rowChatAction}
            icon={<IconNewChatOutlineRegular size={13} />}
            aria-label={`${t('create.chat')}: ${report.name}`}
            disabled={!report.selected}
            onClick={createInChat}
          >
            {t('create.chat')}
          </Button>
        </div>
      )}
    </li>
  )
}

/** Render the report catalog, run history, generation, and scheduling views. */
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
  const [scheduleReportId, setScheduleReportId] = useState<string>()
  const [refreshing, setRefreshing] = useState(false)
  const [reportDetailClosed, setReportDetailClosed] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const entered = useRef(false)
  const jobAutoSelectFrom = useRef<readonly MerchantReportJob[] | null | undefined>(undefined)
  const [jobAutoSelectVersion, setJobAutoSelectVersion] = useState(0)
  const wideLayout = useWideLayout()

  useEffect(() => {
    if (entered.current) return
    entered.current = true
    void onEnter()
  }, [onEnter])

  const enabledReports = useMemo(
    () => snapshot.reports.filter(report => report.selected),
    [snapshot.reports],
  )
  const generateReport = generatingReportId === undefined
    ? undefined
    : enabledReports.find(report => report.id === generatingReportId)
  const generateMode = generatingReportId !== undefined && generateReport !== undefined
  const configMode = generateMode || scheduling
  const selectedReport = snapshot.reports.find(report => report.id === selectedReportId)
  const scheduleReport = enabledReports.find(report => report.id === scheduleReportId) ?? enabledReports[0]

  useEffect(() => {
    if (!wideLayout || view !== 'reports' || configMode || reportDetailClosed) return
    if (snapshot.phase !== 'ready' || snapshot.reports.length === 0) return
    if (selectedReportId !== undefined && snapshot.reports.some(report => report.id === selectedReportId)) return
    const first = snapshot.reports[0]
    if (first !== undefined) onSelectReport(first.id)
  }, [
    configMode,
    onSelectReport,
    reportDetailClosed,
    selectedReportId,
    snapshot.phase,
    snapshot.reports,
    view,
    wideLayout,
  ])

  useEffect(() => {
    if (generatingReportId === undefined || snapshot.phase !== 'ready') return
    if (enabledReports.some(report => report.id === generatingReportId)) return
    onCancelGenerate()
  }, [enabledReports, generatingReportId, onCancelGenerate, snapshot.phase])

  const armJobAutoSelect = useCallback((waitForChange: boolean): void => {
    if (!wideLayout) {
      jobAutoSelectFrom.current = undefined
      return
    }
    jobAutoSelectFrom.current = waitForChange ? jobs.records : null
    setJobAutoSelectVersion(current => current + 1)
  }, [jobs.records, wideLayout])

  useEffect(() => {
    const marker = jobAutoSelectFrom.current
    if (marker === undefined || !wideLayout || view !== 'jobs') return
    if (jobs.phase === 'error') {
      jobAutoSelectFrom.current = undefined
      return
    }
    if (jobs.phase !== 'ready') return
    if (marker !== null && jobs.records === marker) {
      if (jobs.error !== null) jobAutoSelectFrom.current = undefined
      return
    }
    jobAutoSelectFrom.current = undefined
    const first = jobs.records[0]
    if (first === undefined) return
    if (selectedJobId === undefined || !jobs.records.some(job => job.id === selectedJobId)) {
      onSelectJob(first.id)
    }
  }, [jobAutoSelectVersion, jobs.error, jobs.phase, jobs.records, onSelectJob, selectedJobId, view, wideLayout])

  useEffect(() => {
    if (view !== 'reports' || configMode) return
    const handleKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === '/' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
        && !isTypingTarget(event.target)) {
        event.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
        return
      }
      if (event.key === 'Escape' && event.target === searchRef.current && search.trim() !== '') {
        event.preventDefault()
        setSearch('')
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => { document.removeEventListener('keydown', handleKeyDown) }
  }, [configMode, search, view])

  const visibleReports = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return snapshot.reports.filter((report) => {
      if (usedOnly && !report.selected) return false
      if (query === '') return true
      return report.name.toLocaleLowerCase().includes(query)
        || report.description?.toLocaleLowerCase().includes(query) === true
    })
  }, [search, snapshot.reports, usedOnly])

  const searchChanged = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    setSearch(event.target.value)
  }, [])
  const clearFilters = useCallback((): void => {
    setSearch('')
    setUsedOnly(false)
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
    setReportDetailClosed(false)
    setScheduling(true)
    const initial = selectedReport?.selected === true ? selectedReport.id : enabledReports[0]?.id
    setScheduleReportId(initial)
    if (initial !== undefined && initial !== selectedReportId) onSelectReport(initial)
  }, [enabledReports, onSelectReport, selectedReport, selectedReportId])

  const openView = useCallback((next: View): void => {
    setCreateMenuOpen(false)
    setScheduling(false)
    if (generatingReportId !== undefined) onCancelGenerate()
    setView(next)
    if (next === 'jobs') {
      armJobAutoSelect(false)
    } else {
      setReportDetailClosed(false)
    }
  }, [armJobAutoSelect, generatingReportId, onCancelGenerate])

  const changeView = useCallback((event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const tabs = event.currentTarget.parentElement
    const next = nextTabIndex(event.key, index)
    const nextTab = tabs?.children.item(next)
    if (!(nextTab instanceof HTMLButtonElement)) return
    nextTab.focus()
    openView(next === 0 ? 'reports' : 'jobs')
  }, [openView])

  const refresh = useCallback((): void => {
    if (refreshing) return
    setRefreshing(true)
    let task: Promise<void>
    if (view === 'reports') {
      task = onRefresh()
    } else {
      if (selectedJobId !== undefined) armJobAutoSelect(true)
      task = onLoadJobs(jobRequest(jobStatus, jobs.pageNumber, jobs.pageSize))
    }
    void task.finally(() => { setRefreshing(false) })
  }, [
    armJobAutoSelect,
    jobStatus,
    jobs.pageNumber,
    jobs.pageSize,
    onLoadJobs,
    onRefresh,
    refreshing,
    selectedJobId,
    view,
  ])

  const submitted = useCallback((taskId: string): void => {
    onSubmitted(taskId)
    setJobStatus(undefined)
    setView('jobs')
  }, [onSubmitted])

  const scheduled = useCallback((): void => { setScheduling(false) }, [])
  const cancelSchedule = useCallback((): void => { setScheduling(false) }, [])
  const cancelGenerate = useCallback((): void => { onCancelGenerate() }, [onCancelGenerate])
  const generateSelected = useCallback((): void => {
    if (selectedReport !== undefined && selectedReport.selected) onStartGenerate(selectedReport.id)
  }, [onStartGenerate, selectedReport])
  const closeReport = useCallback((): void => {
    setReportDetailClosed(true)
    onCloseDetail()
  }, [onCloseDetail])
  const selectCatalogReport = useCallback((id: string): void => {
    setReportDetailClosed(false)
    onSelectReport(id)
  }, [onSelectReport])
  const selectConfigReport = useCallback((id: string): void => {
    setReportDetailClosed(false)
    if (scheduling) {
      setScheduleReportId(id)
      onSelectReport(id)
      return
    }
    if (id === generatingReportId) return
    onSelectReport(id)
    onStartGenerate(id)
  }, [generatingReportId, onSelectReport, onStartGenerate, scheduling])
  const toggleSelectedUsed = useCallback((selected: boolean): void => {
    if (selectedReport !== undefined) onToggleUsed(selectedReport.id, selected)
  }, [onToggleUsed, selectedReport])
  const changeJobStatus = useCallback((status: MerchantReportJobStatus | undefined): void => {
    setJobStatus(status)
    armJobAutoSelect(true)
    void onLoadJobs(jobRequest(status, 1))
  }, [armJobAutoSelect, onLoadJobs])
  const changeJobPage = useCallback((pageNumber: number): void => {
    armJobAutoSelect(true)
    void onLoadJobs(jobRequest(jobStatus, pageNumber))
  }, [armJobAutoSelect, jobStatus, onLoadJobs])
  const refreshJobs = useCallback((): void => { refresh() }, [refresh])
  const retryJob = useCallback((): void => {
    if (jobDetail === undefined) return
    const report = snapshot.reports.find(item => item.id === jobDetail.reportId)
    if (report === undefined) return
    onRetryJob(jobDetail)
    onSelectReport(report.id)
    setReportDetailClosed(false)
    setView('reports')
    if (report.selected) onStartGenerate(report.id)
  }, [jobDetail, onRetryJob, onSelectReport, onStartGenerate, snapshot.reports])
  const retrySelectedJobDetail = useCallback((): void => {
    if (selectedJobId !== undefined) onRetryJobDetail(selectedJobId)
  }, [onRetryJobDetail, selectedJobId])
  const createGeneralChat = useCallback((): void => {
    setCreateMenuOpen(false)
    onCreateByChat()
  }, [onCreateByChat])
  const rowCreateInChat = useCallback((report: MerchantReport): void => {
    onCreateByChat(report)
  }, [onCreateByChat])

  const filteredActive = search.trim() !== '' || usedOnly
  const listCount = filteredActive
    ? formatCopy(t, 'list.countMatches', {
      matched: String(visibleReports.length),
      total: String(snapshot.reports.length),
    })
    : formatCopy(t, 'list.count', { count: String(snapshot.reports.length) })
  const listHint = visibleReports.length === 0 ? t('list.hintEmpty') : t('list.hint')
  const subtitle = view === 'jobs'
    ? t('subtitle.jobs')
    : scheduling
      ? t('subtitle.schedule')
      : generateMode
        ? t('subtitle.generate')
        : t('subtitle.reports')
  const navNote = view === 'jobs'
    ? t('nav.note.jobs')
    : scheduling
      ? t('nav.note.schedule')
      : generateMode
        ? t('nav.note.generate')
        : ''
  const jobReport = jobDetail === undefined
    ? undefined
    : snapshot.reports.find(report => report.id === jobDetail.reportId)
  const hasDetail = view === 'jobs'
    ? selectedJobId !== undefined
    : configMode || (selectedReport !== undefined && !reportDetailClosed)
  const reportsTabId = 'report-center-tab-reports'
  const jobsTabId = 'report-center-tab-jobs'
  const reportsPanelId = 'report-center-panel-reports'
  const jobsPanelId = 'report-center-panel-jobs'

  let detail: ReactNode = null
  if (view === 'jobs' && selectedJobId !== undefined) {
    detail = (
      <JobDetail
        key={selectedJobId}
        job={jobDetail}
        report={jobReport}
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
    )
  } else if (view === 'reports' && scheduling) {
    detail = (
      <ScheduleReport
        report={scheduleReport}
        shops={shops.records}
        t={t}
        onSubmit={onCreateSchedule}
        onCancel={cancelSchedule}
        onCreated={scheduled}
      />
    )
  } else if (view === 'reports' && generateReport !== undefined) {
    detail = (
      <GenerateReport
        key={generateReport.id}
        report={generateReport}
        shops={shops.records}
        t={t}
        onSubmit={onSubmit}
        onCancel={cancelGenerate}
        onSubmitted={submitted}
      />
    )
  } else if (view === 'reports' && selectedReport !== undefined && !reportDetailClosed) {
    const position = snapshot.reports.findIndex(report => report.id === selectedReport.id) + 1
    detail = (
      <ReportDetail
        key={selectedReport.id}
        report={selectedReport}
        t={t}
        pending={pendingReportId === selectedReport.id}
        position={position}
        total={snapshot.reports.length}
        onToggleUsed={toggleSelectedUsed}
        onGenerate={generateSelected}
        onClose={closeReport}
      />
    )
  }

  let mainPane: ReactNode
  if (view === 'jobs') {
    mainPane = (
      <div id={jobsPanelId} role="tabpanel" aria-labelledby={jobsTabId} className={css.panel}>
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
    )
  } else if (configMode) {
    mainPane = (
      <div id={reportsPanelId} role="tabpanel" aria-labelledby={reportsTabId} className={css.panel}>
        <div className={css.catalogIntro}>
          <h2>{t('config.selectReport')}</h2>
          <p>{t(scheduling ? 'config.scheduleHint' : 'config.generateHint')}</p>
        </div>
        {enabledReports.length === 0
          ? <div className={css.empty} role="status"><strong>{t('config.noReports')}</strong></div>
          : (
            <ul className={clsx(css.reportList, css.reportListCompact)} aria-label={t('list.label')}>
              {enabledReports.map((report) => {
                const index = snapshot.reports.findIndex(item => item.id === report.id) + 1
                const selected = scheduling ? scheduleReport?.id === report.id : generateReport?.id === report.id
                return (
                  <ReportRow
                    key={report.id}
                    report={report}
                    index={index}
                    selected={selected}
                    compact
                    t={t}
                    onSelect={selectConfigReport}
                    onCreateInChat={rowCreateInChat}
                  />
                )
              })}
            </ul>
          )}
        <div className={css.configTip}>
          <span>{t(scheduling ? 'config.scheduleTip' : 'config.generateTip')}</span>
          <button type="button" className={css.textButton} onClick={createGeneralChat}>
            {t(scheduling ? 'config.chatFirst' : 'config.chatGeneral')}
          </button>
        </div>
        <div className={css.handoffSpacer} />
        <HandoffCard variant={scheduling ? 'schedule' : 'reports'} t={t} />
      </div>
    )
  } else {
    mainPane = (
      <div id={reportsPanelId} role="tabpanel" aria-labelledby={reportsTabId} className={css.panel}>
        <div className={css.toolbar}>
          <div className={css.search}>
            <Input
              ref={searchRef}
              className={css.searchInput ?? ''}
              type="search"
              icon={<IconSearchOutlineRegular size={14} />}
              aria-label={t('search.label')}
              placeholder={t('search.placeholder')}
              value={search}
              onChange={searchChanged}
            />
            <span className={css.searchKey} aria-hidden="true">{t('search.shortcut')}</span>
          </div>
          <Checkbox
            className={css.filterCheck}
            label={t('filter.usedOnly')}
            checked={usedOnly}
            onChange={setUsedOnly}
          />
        </div>
        <div className={css.listMeta}>
          <span><b>{t('list.catalog')}</b> · {listCount}</span>
          <span>{listHint}</span>
        </div>
        <CatalogFeedback snapshot={snapshot} t={t} onRetry={refresh} />
        {snapshot.phase === 'ready' && visibleReports.length === 0
          ? (
            <div className={css.empty} role="status">
              <span className={css.emptyMark} aria-hidden="true"><IconSearchOutlineRegular size={18} /></span>
              <strong>{t(filteredActive ? 'list.noMatches' : 'list.empty')}</strong>
              {filteredActive && <p>{t('list.noMatchesDescription')}</p>}
              {filteredActive && (
                <button type="button" className={css.textButton} onClick={clearFilters}>
                  {t('list.clearFilters')}
                </button>
              )}
            </div>
          )
          : (
            <ul className={css.reportList} aria-label={t('list.label')}>
              {visibleReports.map((report) => {
                const index = snapshot.reports.findIndex(item => item.id === report.id) + 1
                return (
                  <ReportRow
                    key={report.id}
                    report={report}
                    index={index}
                    selected={selectedReportId === report.id}
                    compact={false}
                    t={t}
                    onSelect={selectCatalogReport}
                    onCreateInChat={rowCreateInChat}
                  />
                )
              })}
            </ul>
          )}
        <div className={css.handoffSpacer} />
        <HandoffCard variant="reports" t={t} />
      </div>
    )
  }

  return (
    <section className={css.page} aria-label={t('title')} data-testid="report-center-page">
      <div className={css.pageInner}>
        <header className={css.top}>
          <div className={css.titleBlock}>
            <h1 className={css.title}>{t('title')}<span className={css.titleMicro}>{t('title.micro')}</span></h1>
            <p className={css.subtitle}>{subtitle}</p>
          </div>
          <div className={css.actions}>
            <Button
              variant="outline"
              className={css.headerButton}
              disabled={refreshing}
              aria-busy={refreshing || undefined}
              icon={<IconRefreshOutlineRegular size={14} className={refreshing ? css.spinning : undefined} />}
              onClick={refresh}
            >
              {t('action.refresh')}
            </Button>
            <Menu
              open={createMenuOpen}
              onClose={closeCreateMenu}
              align="end"
              portal
              autoFocus
              listClassName={css.createMenu}
              anchor={(
                <span className={css.createGroup}>
                  <Button
                    variant="primary"
                    className={css.createMain}
                    icon={<IconPlusOutlineRegular size={13} />}
                    aria-haspopup="menu"
                    aria-expanded={createMenuOpen}
                    onClick={toggleCreateMenu}
                  >
                    {t('action.create')}
                  </Button>
                  <Button
                    variant="primary"
                    className={css.createToggle}
                    aria-label={t('create.more')}
                    aria-haspopup="menu"
                    aria-expanded={createMenuOpen}
                    icon={<IconChevronDownOutlineRegular size={12} />}
                    onClick={toggleCreateMenu}
                  />
                </span>
              )}
            >
              <MenuItemButton
                onSelect={createFromChat}
              >
                <span className={css.menuCopy}>
                  <span className={css.menuIcon} aria-hidden="true"><IconNewChatOutlineRegular size={16} /></span>
                  <span className={css.menuText}>
                    <strong>{t('create.chat')}</strong>
                    <small aria-hidden="true">{t('create.chatDescription')}</small>
                  </span>
                </span>
              </MenuItemButton>
              <MenuItemButton
                onSelect={createFromSchedule}
              >
                <span className={css.menuCopy}>
                  <span className={css.menuIcon} aria-hidden="true"><IconClockOutlineRegular size={16} /></span>
                  <span className={css.menuText}>
                    <strong>{t('create.schedule')}</strong>
                    <small aria-hidden="true">{t('create.scheduleDescription')}</small>
                  </span>
                </span>
              </MenuItemButton>
            </Menu>
          </div>
        </header>

        <nav className={css.nav} aria-label={t('tabs.label')}>
          <div className={css.tabs} role="tablist" aria-label={t('tabs.label')}>
            {([
              ['reports', t('tab.reports'), String(snapshot.reports.length), reportsTabId, reportsPanelId],
              ['jobs', t('tab.jobs'), String(jobs.total), jobsTabId, jobsPanelId],
            ] as const).map(([value, label, count, id, panelId], index) => (
              <button
                key={value}
                type="button"
                role="tab"
                id={id}
                aria-controls={panelId}
                aria-selected={view === value}
                tabIndex={view === value ? 0 : -1}
                className={css.tab}
                onClick={() => { openView(value) }}
                onKeyDown={(event) => { changeView(event, index) }}
              >
                {label}{' '}
                <span className={css.tabCount}>{count}</span>
              </button>
            ))}
          </div>
          {navNote !== '' && <div className={css.navNote}>{navNote}</div>}
        </nav>

        <div className={clsx(
          css.workspace,
          configMode && css.workspaceConfig,
          hasDetail && !configMode && css.workspaceDetail,
          !hasDetail && css.workspaceCollapsed,
        )}>
          <section className={css.mainPane} aria-label={configMode ? t('config.selectReport') : view === 'jobs' ? t('tab.jobs') : t('list.label')}>
            {mainPane}
          </section>
          {detail}
        </div>
      </div>
    </section>
  )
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
  const jobDetailRequest = useRef(0)

  const loadJobDetail = useCallback((id: string): void => {
    const request = ++jobDetailRequest.current
    setJobDetail(undefined)
    setJobDetailError(undefined)
    setJobDetailLoading(true)
    void actions.onLoadJob(id).then((result) => {
      if (request !== jobDetailRequest.current) return
      if (result.ok) {
        setJobDetail(result.job)
      } else {
        setJobDetailError(result.message)
      }
    }).catch(() => {
      if (request === jobDetailRequest.current) setJobDetailError(t('error.jobs'))
    }).finally(() => {
      if (request === jobDetailRequest.current) setJobDetailLoading(false)
    })
  }, [actions, t])

  const retryJobDetail = useCallback((id: string): void => {
    loadJobDetail(id)
  }, [loadJobDetail])
  const selectReport = useCallback((id: string): void => {
    jobDetailRequest.current += 1
    setSelectedJobId(undefined)
    setJobDetail(undefined)
    setJobDetailError(undefined)
    setJobDetailLoading(false)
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
    void actions.onToggleUsed(id, selected)
      .catch(() => undefined)
      .finally(() => {
        setPendingReportId(current => current === id ? undefined : current)
      })
  }, [actions])
  const closeDetail = useCallback((): void => {
    jobDetailRequest.current += 1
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

  return (
    <ReportCenterView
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
  )
}

function HandoffCard({ variant, t }: {
  readonly variant: 'reports' | 'schedule'
  readonly t: (key: ReportCenterCopyKey) => string
}): ReactNode {
  const schedule = variant === 'schedule'
  return (
    <aside className={css.handoff} aria-label={t(schedule ? 'handoff.schedule.title' : 'handoff.title')}>
      <div className={css.handoffKicker}>{t(schedule ? 'handoff.schedule.kicker' : 'handoff.kicker')}</div>
      <h2>{t(schedule ? 'handoff.schedule.title' : 'handoff.title')}</h2>
      <p>{t(schedule ? 'handoff.schedule.description' : 'handoff.description')}</p>
      <div className={css.handoffFlow} aria-hidden="true">
        {schedule
          ? (
            <>
              <span>{t('handoff.schedule.step.due')}</span>
              <i />
              <span>{t('handoff.schedule.step.chat')}</span>
              <i />
              <span className={css.handoffFlowEnd}>{t('handoff.schedule.step.generate')}</span>
            </>
          )
          : (
            <>
              <span>{t('handoff.step.generate')}</span>
              <i />
              <span>{t('handoff.step.artifact')}</span>
              <i />
              <span className={css.handoffFlowEnd}>{t('handoff.step.chat')}</span>
            </>
          )}
      </div>
    </aside>
  )
}

function CatalogFeedback({ snapshot, t, onRetry }: {
  readonly snapshot: ReportCatalogSnapshot
  readonly t: (key: ReportCenterCopyKey) => string
  readonly onRetry: () => void
}): ReactNode {
  if (snapshot.phase === 'loading' && snapshot.reports.length === 0) {
    return (
      <div className={css.loading} role="status" aria-label={t('list.loading')}>
        <span /><span /><span />
      </div>
    )
  }
  if (snapshot.phase === 'error' || snapshot.error !== null) {
    return (
      <div className={css.errorBanner} role="alert">
        <span>{snapshot.error ?? t('error.load')}</span>
        <Button variant="outline" size="sm" onClick={onRetry}>{t('action.retry')}</Button>
      </div>
    )
  }
  return null
}

function JobsFeedback({ jobs, t }: {
  readonly jobs: ReportJobsSnapshot
  readonly t: (key: ReportCenterCopyKey) => string
}): ReactNode {
  if (jobs.phase === 'loading' && jobs.records.length === 0) {
    return (
      <div className={css.loading} role="status" aria-label={t('list.jobsLoading')}>
        <span /><span /><span />
      </div>
    )
  }
  if (jobs.phase === 'error' || jobs.error !== null) {
    return <div className={css.errorBanner} role="alert">{jobs.error ?? t('error.jobs')}</div>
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

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

function nextTabIndex(key: string, current: number): 0 | 1 {
  if (key === 'Home') return 0
  if (key === 'End') return 1
  return current === 0 ? 1 : 0
}

function useWideLayout(): boolean {
  const query = '(min-width: 768px)'
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true
    return window.matchMedia(query).matches
  })
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const media = window.matchMedia(query)
    const update = (): void => { setMatches(media.matches) }
    update()
    media.addEventListener('change', update)
    return () => { media.removeEventListener('change', update) }
  }, [])
  return matches
}
