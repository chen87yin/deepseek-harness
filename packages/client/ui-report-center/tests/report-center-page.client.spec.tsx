// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReportCenterView, type ReportCenterViewProps } from '../src/client/ReportCenterPage.tsx'
import { en } from '../src/client/locales.ts'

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

function view(overrides: Partial<ReportCenterViewProps> = {}) {
  const props: ReportCenterViewProps = {
    t: key => en[key],
    snapshot: { phase: 'ready', reports, error: null },
    jobs: { phase: 'ready', records: [], total: 0, pageNumber: 1, pageSize: 20, error: null },
    shops: { phase: 'ready', records: [], error: null },
    onRefresh: vi.fn(),
    onSelectReport: vi.fn(),
    onSelectJob: vi.fn(),
    onToggleUsed: vi.fn(async () => undefined),
    onCloseDetail: vi.fn(),
    onOpenLatestJob: vi.fn(),
    onStartGenerate: vi.fn(),
    onCancelGenerate: vi.fn(),
    onSubmit: vi.fn(async () => ({ ok: true as const, taskId: 'job-1' })),
    onSubmitted: vi.fn(),
    onLoadJobs: vi.fn(async () => undefined),
    onRetryJob: vi.fn(),
    onDownload: vi.fn(),
    selectedReportId: undefined,
    selectedJobId: undefined,
    ...overrides,
  }
  return { props, ...render(<ReportCenterView {...props} />) }
}

describe('report center view', () => {
  it('filters reports by localized name and description', async () => {
    const user = userEvent.setup()
    view()

    await user.type(screen.getByRole('searchbox', { name: en['search.label'] }), '经营')
    expect(screen.getByRole('button', { name: '周报' })).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Monthly review' })).toBeNull()

    await user.clear(screen.getByRole('searchbox', { name: en['search.label'] }))
    await user.type(screen.getByRole('searchbox', { name: en['search.label'] }), 'monthly')
    expect(screen.getByRole('button', { name: 'Monthly review' })).not.toBeNull()
  })

  it('limits the report list to reports the tenant has used', async () => {
    const user = userEvent.setup()
    view()

    await user.click(screen.getByRole('checkbox', { name: en['filter.usedOnly'] }))
    expect(screen.getByRole('button', { name: '周报' })).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Monthly review' })).toBeNull()
  })

  it('shows an empty state when filtering removes every report', async () => {
    const user = userEvent.setup()
    view()

    await user.click(screen.getByRole('checkbox', { name: en['filter.usedOnly'] }))
    await user.type(screen.getByRole('searchbox', { name: en['search.label'] }), 'not found')
    expect(screen.getByText(en['list.noMatches'])).not.toBeNull()
  })

  it('shows loading rows before the catalog is ready', () => {
    view({ snapshot: { phase: 'loading', reports: [], error: null } })
    expect(screen.getByRole('status', { name: en['list.loading'] })).not.toBeNull()
  })

  it('keeps populated reports visible after refresh failure and offers retry', async () => {
    const user = userEvent.setup()
    const onRefresh = vi.fn()
    view({
      onRefresh,
      snapshot: { phase: 'error', reports, error: en['error.load'] },
    })

    expect(screen.getByRole('button', { name: '周报' })).not.toBeNull()
    expect(screen.getByRole('alert').textContent).toContain(en['error.load'])
    await user.click(screen.getByRole('button', { name: en['action.retry'] }))
    expect(onRefresh).toHaveBeenCalledOnce()
  })

  it('selects a report row and exposes it as expanded', async () => {
    const user = userEvent.setup()
    const onSelectReport = vi.fn()
    view({ onSelectReport })

    await user.click(screen.getByRole('button', { name: '周报' }))
    expect(onSelectReport).toHaveBeenCalledWith('report-1')
  })

  it('renders report details inside the page when a report is selected', () => {
    view({ selectedReportId: 'report-1' })
    expect(screen.getByRole('complementary', { name: en['detail.title'] })).not.toBeNull()
    expect(screen.getByRole('button', { name: en['detail.generate'] })).not.toBeNull()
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
    await user.click(screen.getByRole('checkbox', { name: '测试店铺' }))
    await user.click(screen.getByRole('button', { name: en['form.submit'] }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      reportId: 'report-1',
      shopIds: ['shop-1'],
    }))
  })
})
