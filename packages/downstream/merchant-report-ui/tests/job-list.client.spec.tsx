// @vitest-environment jsdom

import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { JobList } from '../src/client/JobList.tsx'
import { en } from '../src/client/locales.ts'

const records = [
  {
    id: 'job-1',
    reportId: 'report-1',
    reportName: '周报',
    status: 'SUCCEEDED',
    createdAt: '2026-12-09T10:00:00Z',
    finishedAt: '2026-12-09T10:01:12Z',
  },
  {
    id: 'job-2',
    reportId: 'report-2',
    reportName: '月报',
    status: 'FAILED',
    createdAt: '2026-12-08T10:00:00Z',
    errorCode: 'RPA_TIMEOUT',
    errorMessage: '超时',
  },
] as const

afterEach(cleanup)

function list(overrides: Partial<ComponentProps<typeof JobList>> = {}) {
  const props: ComponentProps<typeof JobList> = {
    t: key => en[key],
    jobs: { phase: 'ready', records, total: 24, pageNumber: 1, pageSize: 20, error: null },
    status: undefined,
    selectedJobId: undefined,
    onStatusChange: vi.fn(),
    onPageChange: vi.fn(),
    onRefresh: vi.fn(),
    onSelect: vi.fn(),
    ...overrides,
  }
  return { props, ...render(<JobList {...props} />) }
}

describe('report job list', () => {
  it('renders every status filter and selects a filter', async () => {
    const user = userEvent.setup()
    const onStatusChange = vi.fn()
    list({ onStatusChange })
    expect(screen.getAllByRole('button', { name: en['jobs.filter.all'] }).length).toBe(1)
    await user.click(screen.getByRole('button', { name: en['status.failed'] }))
    expect(onStatusChange).toHaveBeenCalledWith('FAILED')
  })

  it('selects a job row', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    list({ onSelect })
    await user.click(screen.getByRole('row', { name: '周报' }))
    expect(onSelect).toHaveBeenCalledWith('job-1')
  })

  it('selects a job row from the keyboard', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    list({ onSelect })

    screen.getByRole('row', { name: '周报' }).focus()
    await user.keyboard('{Enter}')
    expect(onSelect).toHaveBeenCalledWith('job-1')
  })

  it('renders localized status labels instead of wire enums', () => {
    list()

    const rows = screen.getByRole('table', { name: en['tab.jobs'] })
    expect(within(rows).getByText(en['status.succeeded'])).not.toBeNull()
    expect(within(rows).getByText(en['status.failed'])).not.toBeNull()
    expect(within(rows).queryByText('SUCCEEDED')).toBeNull()
    expect(within(rows).queryByText('FAILED')).toBeNull()
  })

  it('formats submission time and elapsed duration', () => {
    list()
    const rows = screen.getByRole('table', { name: en['tab.jobs'] })
    const submitted = new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(records[0].createdAt))
    expect(within(rows).getByText(submitted)).not.toBeNull()
    expect(within(rows).queryByText(records[0].createdAt)).toBeNull()
    expect(within(rows).getByRole('columnheader', { name: en['jobs.duration'] })).toBeTruthy()
    expect(within(screen.getByRole('row', { name: '周报' })).getByText('1m 12s')).toBeTruthy()
    expect(within(screen.getByRole('row', { name: '月报' })).getByText(en['jobs.durationMissing'])).toBeTruthy()
  })

  it('renders and filters canceled runs', async () => {
    const user = userEvent.setup()
    const onStatusChange = vi.fn()
    list({
      onStatusChange,
      jobs: {
        phase: 'ready',
        records: [{
          id: 'job-3',
          reportId: 'report-1',
          reportName: '周报',
          status: 'CANCELED',
          createdAt: '2026-12-09T09:57:16Z',
        }],
        total: 1,
        pageNumber: 1,
        pageSize: 20,
        error: null,
      },
    })

    expect(within(screen.getByRole('table', { name: en['tab.jobs'] }))
      .getByText(en['status.canceled'])).not.toBeNull()
    await user.click(screen.getByRole('button', { name: en['status.canceled'] }))
    expect(onStatusChange).toHaveBeenCalledWith('CANCELED')
  })

  it('moves between pages only when another page exists', async () => {
    const user = userEvent.setup()
    const onPageChange = vi.fn()
    list({ onPageChange })
    expect(screen.getByText(en['jobs.total'].replace('{total}', '24'))).toBeTruthy()
    expect(screen.getByText(en['jobs.page'].replace('{page}', '1').replace('{pages}', '2'))).toBeTruthy()
    await user.click(screen.getByRole('button', { name: en['jobs.next'] }))
    expect(onPageChange).toHaveBeenCalledWith(2)
  })

  it('shows a filtered empty state inside the table', () => {
    list({
      status: 'FAILED',
      jobs: {
        phase: 'ready',
        records: [],
        total: 0,
        pageNumber: 1,
        pageSize: 10,
        error: null,
      },
    })
    expect(screen.getByText(
      en['list.jobsEmptyFiltered'].replace('{status}', en['status.failed']),
    )).toBeTruthy()
  })
})
