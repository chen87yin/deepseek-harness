// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import {
  ReportCenterPage,
  ReportCenterView,
  type ReportCenterPageProps,
  type ReportCenterViewProps,
} from '../src/client/ReportCenterPage.tsx'
import { en } from '../src/client/locales.ts'

function reportButton(name: string): string {
  return en['list.viewReport'].replace('{name}', name)
}

const reports = [
  {
    id: 'report-1',
    name: '周报',
    description: '汇总每周经营数据',
    parameterSchema: { type: 'object' },
    sortOrder: 10,
    selected: true,
  },
  {
    id: 'report-2',
    name: 'Monthly review',
    description: 'Summarize monthly performance',
    parameterSchema: { type: 'object' },
    sortOrder: 20,
    selected: false,
  },
] as const

afterEach(cleanup)
beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(any-hover: hover)',
    addEventListener() {},
    removeEventListener() {},
  }))
})

function view(overrides: Partial<ReportCenterViewProps> = {}) {
  const props: ReportCenterViewProps = {
    t: key => en[key],
    snapshot: { phase: 'ready', reports, error: null },
    jobs: { phase: 'ready', records: [], total: 0, pageNumber: 1, pageSize: 20, error: null },
    shops: { phase: 'ready', records: [], error: null },
    onRefresh: vi.fn(),
    onEnter: vi.fn(async () => undefined),
    onSelectReport: vi.fn(),
    onSelectJob: vi.fn(),
    onToggleUsed: vi.fn(),
    onCloseDetail: vi.fn(),
    onStartGenerate: vi.fn(),
    onCancelGenerate: vi.fn(),
    onSubmit: vi.fn(async () => ({ ok: true as const, taskId: 'job-1' })),
    onSubmitted: vi.fn(),
    onLoadJobs: vi.fn(async () => undefined),
    onRetryJobDetail: vi.fn(),
    onRetryJob: vi.fn(),
    onDownload: vi.fn(),
    onAddToConversation: vi.fn(async () => true),
    onCreateByChat: vi.fn(),
    onCreateSchedule: vi.fn(async () => ({ ok: true as const, scheduleId: 'schedule-1' })),
    jobDetailError: undefined,
    selectedReportId: undefined,
    selectedJobId: undefined,
    ...overrides,
  }
  return { props, ...render(<ReportCenterView {...props} />) }
}

function page() {
  const catalog = createSnapshotStore({
    phase: 'ready' as const,
    reports,
    error: null,
  })
  const jobs = createSnapshotStore({
    phase: 'ready' as const,
    records: [{
      id: 'job-1',
      reportId: 'report-1',
      reportName: '周报',
      status: 'SUCCEEDED' as const,
      createdAt: '2026-12-09T10:00:00Z',
    }],
    total: 1,
    pageNumber: 1,
    pageSize: 20,
    error: null,
  })
  const shops = createSnapshotStore({ phase: 'ready' as const, records: [], error: null })
  const props = {
    useCatalog: bindSnapshotSelector(catalog),
    useJobs: bindSnapshotSelector(jobs),
    useShops: bindSnapshotSelector(shops),
    t: (key: keyof typeof en) => en[key],
    onRefresh: vi.fn(async () => undefined),
    onEnter: vi.fn(async () => undefined),
    onSelectReport: vi.fn(),
    onSelectJob: vi.fn(),
    onToggleUsed: vi.fn(async () => undefined),
    onCloseDetail: vi.fn(),
    onSubmit: vi.fn(async () => ({ ok: true as const, taskId: 'job-1' })),
    onSubmitted: vi.fn(),
    onLoadJobs: vi.fn(async () => undefined),
    onLoadJob: vi.fn(async () => ({
      ok: true as const,
      job: {
        id: 'job-1',
        reportId: 'report-1',
        reportName: '周报',
        status: 'SUCCEEDED' as const,
        createdAt: '2026-12-09T10:00:00Z',
        parameterValues: {},
        shopIds: [],
        artifacts: [],
      },
    })),
    onRetryJob: vi.fn(),
    onDownload: vi.fn(),
    onAddToConversation: vi.fn(async () => true),
    onCreateByChat: vi.fn(),
    onCreateSchedule: vi.fn(async () => ({ ok: true as const, scheduleId: 'schedule-1' })),
  } as ReportCenterPageProps
  return render(<ReportCenterPage {...props} />)
}

describe('report center view', () => {
  it('offers dialogue creation and opens the report scheduling sheet', async () => {
    const user = userEvent.setup()
    const onCreateByChat = vi.fn()
    const onCreateSchedule = vi.fn(async () => ({ ok: true as const, scheduleId: 'schedule-1' }))
    view({ onCreateByChat, onCreateSchedule })

    await user.click(screen.getByRole('button', { name: en['action.create'] }))
    expect(onCreateByChat).not.toHaveBeenCalled()
    await user.click(screen.getByRole('menuitem', { name: en['create.chat'] }))
    expect(onCreateByChat).toHaveBeenCalledExactlyOnceWith()

    await user.click(screen.getByRole('button', { name: en['create.more'] }))
    await user.click(screen.getByRole('menuitem', { name: en['create.schedule'] }))
    expect(screen.getByRole('heading', { name: en['schedule.title'] })).not.toBeNull()
    expect(screen.queryByRole('button', { name: reportButton('Monthly review') })).toBeNull()
  })

  it('starts chat creation from an enabled report row with the complete report', async () => {
    const user = userEvent.setup()
    const onCreateByChat = vi.fn()
    const onSelectReport = vi.fn()
    view({ onCreateByChat, onSelectReport })

    await user.click(screen.getByRole('button', { name: `${en['create.chat']}: 周报` }))

    expect(onCreateByChat).toHaveBeenCalledExactlyOnceWith(reports[0])
    expect(onSelectReport).not.toHaveBeenCalled()
  })

  it('keeps chat creation disabled for a report that is not enabled', () => {
    view()
    expect(screen.getByRole<HTMLButtonElement>(
      'button',
      { name: `${en['create.chat']}: Monthly review` },
    ).disabled).toBe(true)
  })

  it('shows whether each report is enabled', () => {
    view()
    expect(screen.getByText(en['status.used'])).not.toBeNull()
    expect(screen.getByText(en['status.unused'])).not.toBeNull()
  })

  it('filters reports by localized name and description', async () => {
    const user = userEvent.setup()
    view()

    await user.type(screen.getByRole('searchbox', { name: en['search.label'] }), '经营')
    expect(screen.getByRole('button', { name: reportButton('周报') })).not.toBeNull()
    expect(screen.queryByRole('button', { name: reportButton('Monthly review') })).toBeNull()

    await user.clear(screen.getByRole('searchbox', { name: en['search.label'] }))
    await user.type(screen.getByRole('searchbox', { name: en['search.label'] }), 'monthly')
    expect(screen.getByRole('button', { name: reportButton('Monthly review') })).not.toBeNull()
  })

  it('limits the report list to reports the tenant has used', async () => {
    const user = userEvent.setup()
    view()

    await user.click(screen.getByRole('checkbox', { name: en['filter.usedOnly'] }))
    expect(screen.getByRole('button', { name: reportButton('周报') })).not.toBeNull()
    expect(screen.queryByRole('button', { name: reportButton('Monthly review') })).toBeNull()
  })

  it('shows an empty state when filtering removes every report', async () => {
    const user = userEvent.setup()
    view()

    await user.click(screen.getByRole('checkbox', { name: en['filter.usedOnly'] }))
    await user.type(screen.getByRole('searchbox', { name: en['search.label'] }), 'not found')
    expect(screen.getByText(en['list.noMatches'])).not.toBeNull()
    await user.click(screen.getByRole('button', { name: en['list.clearFilters'] }))
    expect(screen.getByRole('button', { name: reportButton('周报') })).toBeTruthy()
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: en['filter.usedOnly'] }).checked).toBe(false)
  })

  it('shows loading rows before the catalog is ready', () => {
    view({ snapshot: { phase: 'loading', reports: [], error: null } })
    expect(screen.getByRole('status', { name: en['list.loading'] })).not.toBeNull()
  })

  it('loads report-center data when the page enters', async () => {
    const onEnter = vi.fn(async () => undefined)
    view({ onEnter })

    await vi.waitFor(() => { expect(onEnter).toHaveBeenCalledOnce() })
  })

  it('keeps populated reports visible after refresh failure and offers retry', async () => {
    const user = userEvent.setup()
    const onRefresh = vi.fn(async () => undefined)
    view({
      onRefresh,
      snapshot: { phase: 'error', reports, error: en['error.load'] },
    })

    expect(screen.getByRole('button', { name: reportButton('周报') })).not.toBeNull()
    expect(screen.getByRole('alert').textContent).toContain(en['error.load'])
    await user.click(screen.getByRole('button', { name: en['action.retry'] }))
    expect(onRefresh).toHaveBeenCalledOnce()
  })

  it('selects a report row', async () => {
    const user = userEvent.setup()
    const onSelectReport = vi.fn()
    view({ onSelectReport })

    await user.click(screen.getByRole('button', { name: reportButton('周报') }))
    expect(onSelectReport).toHaveBeenCalledWith('report-1')
  })

  it('renders report details inside the page when a report is selected', () => {
    view({ selectedReportId: 'report-1' })
    expect(screen.getByRole('complementary', { name: en['detail.title'] })).not.toBeNull()
    expect(screen.getByRole('button', { name: en['detail.generate'] })).not.toBeNull()
  })

  it('does not keep report details visible in the run-history view', async () => {
    const user = userEvent.setup()
    view({ selectedReportId: 'report-1' })

    await user.click(screen.getByRole('tab', { name: `${en['tab.jobs']} 0` }))

    expect(screen.queryByRole('complementary', { name: en['detail.title'] })).toBeNull()
    expect(screen.getByRole('table', { name: en['tab.jobs'] })).not.toBeNull()
  })

  it('switches tabs with the arrow keys and moves focus with the selection', async () => {
    const user = userEvent.setup()
    view()
    const reportsTab = screen.getByRole('tab', { name: `${en['tab.reports']} 2` })
    const jobsTab = screen.getByRole('tab', { name: `${en['tab.jobs']} 0` })

    reportsTab.focus()
    await user.keyboard('{ArrowRight}')

    expect(jobsTab.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(jobsTab)
    expect(screen.getByRole('table', { name: en['tab.jobs'] })).not.toBeNull()
  })

  it('switches the selected report detail into the generation form', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn(async () => ({ ok: true as const, taskId: 'job-1' }))
    view({
      selectedReportId: 'report-1',
      generatingReportId: 'report-1',
      shops: {
        phase: 'ready',
        records: [{ id: 'shop-1', name: '测试店铺', status: 'ENABLED', platforms: ['TAOBAO'] }],
        error: null,
      },
      onSubmit,
    })
    await user.click(screen.getByRole('radio', { name: '测试店铺' }))
    await user.click(screen.getByRole('button', { name: en['form.submit'] }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      reportId: 'report-1',
      shopIds: ['shop-1'],
    }))
  })

  it('keeps a run-detail shell visible while a selected run loads', async () => {
    const user = userEvent.setup()
    view({
      selectedJobId: 'job-1',
      selectedReportId: undefined,
      jobDetail: undefined,
      jobDetailLoading: true,
    })
    await user.click(screen.getByRole('tab', { name: `${en['tab.jobs']} 0` }))

    expect(screen.getByRole('complementary', { name: en['jobs.detailTitle'] })).not.toBeNull()
    expect(screen.getByRole('status', { name: en['list.jobsLoading'] })).not.toBeNull()
  })

  it('shows a retry action when a selected run cannot load', async () => {
    const user = userEvent.setup()
    const onRetryJobDetail = vi.fn()
    view({
      selectedJobId: 'job-1',
      selectedReportId: undefined,
      jobDetail: undefined,
      jobDetailLoading: false,
      jobDetailError: '任务不存在',
      onRetryJobDetail,
    })
    await user.click(screen.getByRole('tab', { name: `${en['tab.jobs']} 0` }))

    expect(screen.getByRole('alert').textContent).toContain('任务不存在')
    await user.click(screen.getByRole('button', { name: en['action.retry'] }))
    expect(onRetryJobDetail).toHaveBeenCalledWith('job-1')
  })

  it('closes run details back to the run list', async () => {
    const user = userEvent.setup()
    page()

    await user.click(screen.getByRole('tab', { name: `${en['tab.jobs']} 1` }))
    await user.click(screen.getByRole('row', { name: '周报' }))
    expect(await screen.findByRole('complementary', { name: en['jobs.detailTitle'] })).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: en['jobs.close'] }))

    expect(screen.queryByRole('complementary', { name: en['jobs.detailTitle'] })).toBeNull()
    expect(screen.getByRole('table', { name: en['tab.jobs'] })).not.toBeNull()
  })

  it('focuses search with / and clears the keyword with Escape', async () => {
    const user = userEvent.setup()
    view()
    const search = screen.getByRole('searchbox', { name: en['search.label'] })

    fireEvent.keyDown(document, { key: '/' })
    expect(document.activeElement).toBe(search)
    await user.type(search, '经营')
    expect(search).toHaveProperty('value', '经营')
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(search).toHaveProperty('value', '')
  })

  it('disables the refresh button while the current view reloads', async () => {
    const user = userEvent.setup()
    let finish: (() => void) | undefined
    const onRefresh = vi.fn(() => new Promise<void>((resolve) => { finish = resolve }))
    view({ onRefresh })

    const refresh = screen.getByRole('button', { name: en['action.refresh'] })
    await user.click(refresh)
    expect(refresh.hasAttribute('disabled')).toBe(true)
    expect(refresh.getAttribute('aria-busy')).toBe('true')
    finish?.()
    await vi.waitFor(() => { expect(refresh.hasAttribute('disabled')).toBe(false) })
  })

  it('auto-selects the first report when the desktop layout can show both panes', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(any-hover: hover)' || query === '(min-width: 768px)',
      addEventListener() {},
      removeEventListener() {},
    }))
    const onSelectReport = vi.fn()
    view({ onSelectReport })
    await vi.waitFor(() => { expect(onSelectReport).toHaveBeenCalledWith('report-1') })
  })

  it('keeps only enabled reports in the generation picker', () => {
    view({ selectedReportId: 'report-1', generatingReportId: 'report-1' })
    expect(screen.getByRole('button', { name: reportButton('周报') })).toBeTruthy()
    expect(screen.queryByRole('button', { name: reportButton('Monthly review') })).toBeNull()
    expect(screen.getByRole('heading', { name: en['form.title'] })).toBeTruthy()
  })
})
