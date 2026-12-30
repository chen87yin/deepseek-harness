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
    onToggleUsed: vi.fn(),
    onGenerate: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  }
  return { props, ...render(<ReportDetail {...props} />) }
}

describe('report detail', () => {
  it('lets an ordinary user enable or disable the report', async () => {
    const user = userEvent.setup()
    const onToggleUsed = vi.fn()
    detail({ onToggleUsed })

    const toggle = screen.getByRole('switch', { name: en['detail.useReport'] })
    expect(toggle.getAttribute('aria-label')).toBe('Enable this report')
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    await user.click(toggle)
    expect(onToggleUsed).toHaveBeenCalledWith(false)
  })

  it('blocks generation until the report is enabled', () => {
    detail({ report: { ...report, selected: false } })
    expect(screen.getByRole('button', { name: en['detail.generate'] }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByText(en['detail.useFirst'])).not.toBeNull()
  })

  it('disables the usage switch while its request is pending', () => {
    detail({ pending: true })
    expect(screen.getByRole('switch', { name: en['detail.useReport'] }).hasAttribute('disabled')).toBe(true)
  })

  it('shows the shop requirement and schema-derived parameter requirements', () => {
    detail({
      report: {
        ...report,
        parameterSchema: {
          type: 'object',
          required: ['date_period'],
          properties: {
            date_period: {
              type: 'object',
              title: 'Date range',
              description: 'Week to summarize',
            },
            note: {
              type: 'string',
              title: 'Note',
            },
          },
        },
      },
    })

    expect(screen.getByText(en['detail.requirements'])).not.toBeNull()
    expect(screen.getByText(en['form.shops'])).not.toBeNull()
    expect(screen.getByText('Date range')).not.toBeNull()
    expect(screen.getByText('Week to summarize')).not.toBeNull()
    expect(screen.getByText('Required')).not.toBeNull()
    expect(screen.getByText('Note')).not.toBeNull()
    expect(screen.getByText('Optional')).not.toBeNull()
  })

  it('does not claim a latest run without an authoritative report-scoped query', () => {
    detail()
    expect(screen.queryByText(en['detail.latestRun'])).toBeNull()
  })

  it('shows the catalog position, requirement count, and shared-state note', () => {
    detail({ position: 1, total: 2 })
    expect(screen.getByText('01 / 02 · 1 ITEMS')).toBeTruthy()
    expect(screen.getByText(en['detail.note'])).toBeTruthy()
  })
})
