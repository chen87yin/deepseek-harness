// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReportDetail } from '../src/client/ReportDetail.tsx'
import { en } from '../src/client/locales.ts'

const report = {
  id: 'report-1',
  name: '周报',
  description: '汇总每周经营数据',
  parameterSchema: { type: 'object' },
  sortOrder: 10,
  selected: true,
} as const

afterEach(cleanup)

function detail(overrides: Partial<ComponentProps<typeof ReportDetail>> = {}) {
  const props: ComponentProps<typeof ReportDetail> = {
    report,
    t: key => en[key],
    pending: false,
    latestJob: undefined,
    onToggleUsed: vi.fn(),
    onGenerate: vi.fn(),
    onClose: vi.fn(),
    onOpenLatestJob: vi.fn(),
    ...overrides,
  }
  return { props, ...render(<ReportDetail {...props} />) }
}

describe('report detail', () => {
  it('lets an ordinary user add or remove the report from used reports', async () => {
    const user = userEvent.setup()
    const onToggleUsed = vi.fn()
    detail({ onToggleUsed })

    const toggle = screen.getByRole('switch', { name: en['detail.useReport'] })
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    await user.click(toggle)
    expect(onToggleUsed).toHaveBeenCalledWith(false)
  })

  it('blocks generation until an unused report is selected', () => {
    detail({ report: { ...report, selected: false } })
    expect(screen.getByRole('button', { name: en['detail.generate'] }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByText(en['detail.useFirst'])).not.toBeNull()
  })

  it('disables the usage switch while its request is pending', () => {
    detail({ pending: true })
    expect(screen.getByRole('switch', { name: en['detail.useReport'] }).hasAttribute('disabled')).toBe(true)
  })

  it('opens the latest run from the report detail', async () => {
    const user = userEvent.setup()
    const onOpenLatestJob = vi.fn()
    detail({
      onOpenLatestJob,
      latestJob: {
        id: 'job-1',
        reportId: report.id,
        reportName: report.name,
        status: 'SUCCEEDED',
        createdAt: '2026-12-09T10:00:00Z',
        finishedAt: '2026-12-09T10:01:00Z',
      },
    })
    await user.click(screen.getByRole('button', { name: en['detail.latestRun'] }))
    expect(onOpenLatestJob).toHaveBeenCalledWith('job-1')
    expect(screen.getByText(en['status.succeeded'])).not.toBeNull()
    expect(screen.queryByText('SUCCEEDED')).toBeNull()
  })
})
