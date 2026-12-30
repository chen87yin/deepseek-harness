// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GenerateReport } from '../src/client/GenerateReport.tsx'
import { en } from '../src/client/locales.ts'

const report = {
  id: 'report-1',
  name: '周报',
  description: '汇总每周经营数据',
  parameterSchema: {
    type: 'object',
    required: ['date_period'],
    properties: {
      date_period: {
        type: 'object',
        title: '取数周期',
        required: ['from', 'to'],
        properties: {
          from: { type: 'string', format: 'date' },
          to: { type: 'string', format: 'date' },
        },
      },
    },
  },
  sortOrder: 10,
  selected: true,
} as const

const shops = [{
  id: 'shop-1',
  name: '南窗物香氛旗舰店',
  status: 'ENABLED',
  platforms: ['TAOBAO'],
}, {
  id: 'shop-2',
  name: '南窗物抖音店',
  status: 'ENABLED',
  platforms: ['DOUYIN'],
}] as const

afterEach(cleanup)

function form(overrides: Partial<ComponentProps<typeof GenerateReport>> = {}) {
  let sequence = 0
  const props: ComponentProps<typeof GenerateReport> = {
    report,
    shops,
    t: key => en[key],
    onCancel: vi.fn(),
    createRequestId: () => `request-${++sequence}`,
    onSubmit: vi.fn(async () => ({ ok: true as const, taskId: 'job-1' })),
    ...overrides,
  }
  return { props, ...render(<GenerateReport {...props} />) }
}

describe('generate report form', () => {
  it('requires at least one shop before submitting', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn(async () => ({ ok: true as const, taskId: 'job-1' }))
    form({ onSubmit })

    await user.click(screen.getByRole('button', { name: en['form.submit'] }))
    expect(screen.getByText(en['form.selectShop'])).not.toBeNull()
    expect(onSubmit).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: '南窗物香氛旗舰店' }))
  })

  it('submits selected shops and the nested date range', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn(async () => ({ ok: true as const, taskId: 'job-1' }))
    form({ onSubmit })

    await user.click(screen.getByRole('radio', { name: '南窗物香氛旗舰店' }))
    await user.type(screen.getByLabelText(en['form.from']), '2026-12-01')
    await user.type(screen.getByLabelText(en['form.to']), '2026-12-07')
    await user.click(screen.getByRole('button', { name: en['form.submit'] }))

    expect(onSubmit).toHaveBeenCalledWith({
      requestId: 'request-1',
      reportId: 'report-1',
      shopIds: ['shop-1'],
      parameters: { date_period: { from: '2026-12-01', to: '2026-12-07' } },
    })
  })

  it('replaces the selected shop when another shop is chosen', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn(async () => ({ ok: true as const, taskId: 'job-1' }))
    form({ onSubmit })

    await user.click(screen.getByRole('radio', { name: '南窗物香氛旗舰店' }))
    await user.click(screen.getByRole('radio', { name: '南窗物抖音店' }))
    await user.type(screen.getByLabelText(en['form.from']), '2026-12-01')
    await user.type(screen.getByLabelText(en['form.to']), '2026-12-07')
    await user.click(screen.getByRole('button', { name: en['form.submit'] }))

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      shopIds: ['shop-2'],
    }))
  })

  it('summarizes the report, shop, and schema values before submission', async () => {
    const user = userEvent.setup()
    form()

    await user.click(screen.getByRole('radio', { name: '南窗物香氛旗舰店' }))
    await user.type(screen.getByLabelText(en['form.from']), '2026-12-01')
    await user.type(screen.getByLabelText(en['form.to']), '2026-12-07')

    const summary = screen.getByRole('status', { name: en['form.summaryTitle'] })
    expect(summary.textContent).toContain('周报')
    expect(summary.textContent).toContain('南窗物香氛旗舰店')
    expect(summary.textContent).toContain('2026-12-01')
    expect(summary.textContent).toContain('2026-12-07')
  })

  it('keeps values and request ID after a failed submission', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn<ComponentProps<typeof GenerateReport>['onSubmit']>()
      .mockResolvedValueOnce({ ok: false, message: '服务繁忙' })
      .mockResolvedValueOnce({ ok: true, taskId: 'job-1' })
    form({ onSubmit })

    await user.click(screen.getByRole('radio', { name: '南窗物香氛旗舰店' }))
    await user.type(screen.getByLabelText(en['form.from']), '2026-12-01')
    await user.type(screen.getByLabelText(en['form.to']), '2026-12-07')
    await user.click(screen.getByRole('button', { name: en['form.submit'] }))
    expect(screen.getByRole('alert').textContent).toContain('服务繁忙')
    expect(screen.getByLabelText<HTMLInputElement>(en['form.from']).value).toBe('2026-12-01')
    await user.click(screen.getByRole('button', { name: en['form.submit'] }))

    expect(onSubmit.mock.calls[0]?.[0].requestId).toBe('request-1')
    expect(onSubmit.mock.calls[1]?.[0].requestId).toBe('request-1')
  })

  it('shows summary placeholders until values are filled', () => {
    form()
    const summary = screen.getByRole('status', { name: en['form.summaryTitle'] })
    expect(summary.textContent).toContain('周报')
    expect(summary.textContent).toContain(en['form.summary.shopMissing'])
    expect(summary.textContent).toContain(en['form.summary.parameterMissing'])
  })

  it('rejects an incomplete or reversed date range before submission', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn(async () => ({ ok: true as const, taskId: 'job-1' }))
    form({ onSubmit })

    await user.click(screen.getByRole('radio', { name: '南窗物香氛旗舰店' }))
    await user.type(screen.getByLabelText(en['form.from']), '2026-12-08')
    await user.click(screen.getByRole('button', { name: en['form.submit'] }))
    expect(screen.getByText(en['form.dateIncomplete'])).toBeTruthy()
    expect(onSubmit).not.toHaveBeenCalled()

    await user.type(screen.getByLabelText(en['form.to']), '2026-12-07')
    await user.click(screen.getByRole('button', { name: en['form.submit'] }))
    expect(screen.getByText(en['form.dateOrder'])).toBeTruthy()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('reports the accepted task after a successful submission', async () => {
    const user = userEvent.setup()
    const onSubmitted = vi.fn()
    form({ onSubmitted })

    await user.click(screen.getByRole('radio', { name: '南窗物香氛旗舰店' }))
    await user.type(screen.getByLabelText(en['form.from']), '2026-12-01')
    await user.type(screen.getByLabelText(en['form.to']), '2026-12-07')
    await user.click(screen.getByRole('button', { name: en['form.submit'] }))

    await vi.waitFor(() => { expect(onSubmitted).toHaveBeenCalledWith('job-1') })
  })
})
