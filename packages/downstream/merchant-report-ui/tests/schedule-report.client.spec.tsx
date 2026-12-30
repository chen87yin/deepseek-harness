// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ScheduleReport } from '../src/client/ScheduleReport.tsx'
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

const textReport = {
  id: 'report-2',
  name: '订单日报',
  description: '按订单查看消耗',
  parameterSchema: {
    type: 'object',
    required: ['order_id'],
    properties: {
      order_id: { type: 'string', title: '订单 ID' },
    },
  },
  sortOrder: 20,
  selected: true,
} as const

const shops = [{
  id: 'shop-1',
  name: '南窗物香氛旗舰店',
  status: 'ENABLED',
  platforms: ['TAOBAO'],
}, {
  id: 'shop-2',
  name: '停用店铺',
  status: 'DISABLED',
  platforms: ['DOUYIN'],
}] as const

afterEach(cleanup)
beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(any-hover: hover)',
    addEventListener() {},
    removeEventListener() {},
  }))
})

function form(overrides: Partial<ComponentProps<typeof ScheduleReport>> = {}) {
  const props: ComponentProps<typeof ScheduleReport> = {
    report,
    shops,
    t: key => en[key],
    onSubmit: vi.fn(async () => ({ ok: true as const, scheduleId: 'schedule-1' })),
    onCancel: vi.fn(),
    onCreated: vi.fn(),
    ...overrides,
  }
  return { props, ...render(<ScheduleReport {...props} />) }
}

async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('radio', { name: '南窗物香氛旗舰店' }))
  await user.type(screen.getByLabelText(en['form.from']), '2026-12-01')
  await user.type(screen.getByLabelText(en['form.to']), '2026-12-07')
}

describe('schedule report form', () => {
  it('creates a daily report schedule with one enabled shop', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn<ComponentProps<typeof ScheduleReport>['onSubmit']>()
    onSubmit.mockResolvedValue({ ok: true, scheduleId: 'schedule-1' })
    const onCreated = vi.fn()
    form({ onSubmit, onCreated })

    expect(screen.getByRole('radio', { name: '停用店铺' }).hasAttribute('disabled')).toBe(true)
    await user.click(screen.getByRole('radio', { name: en['schedule.daily'] }))
    await fillRequired(user)
    fireEvent.change(screen.getByLabelText(en['schedule.time']), { target: { value: '08:30' } })
    await user.click(screen.getByRole('button', { name: en['schedule.save'] }))

    expect(onSubmit).toHaveBeenCalledOnce()
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
      title: 'Scheduled report · 周报 · 南窗物香氛旗舰店',
      timing: {
        kind: 'daily',
        daily: {
          time: '08:30:00',
          time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      },
      target: { kind: 'new_once' },
    })
    expect(onSubmit.mock.calls[0]?.[0].prompt).toContain('reportId: "report-1"')
    expect(onSubmit.mock.calls[0]?.[0].prompt).toContain('shopId: "shop-1"')
    expect(onCreated).toHaveBeenCalledOnce()
    const summary = screen.getByRole('status', { name: en['schedule.summaryTitle'] })
    expect(summary.textContent).toContain('Daily at 08:30')
    expect(summary.textContent).toContain('2026-12-01 to 2026-12-07')
  })

  it('requires a weekday for weekly schedules and retains values after a failed save', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn<ComponentProps<typeof ScheduleReport>['onSubmit']>()
      .mockResolvedValueOnce({ ok: false as const, message: '服务繁忙' })
      .mockResolvedValueOnce({ ok: true as const, scheduleId: 'schedule-1' })
    form({ onSubmit })

    const monday = screen.getByRole<HTMLInputElement>('checkbox', { name: en['schedule.weekday.mon'] })
    expect(monday.checked).toBe(true)
    await fillRequired(user)
    await user.click(monday)
    await user.click(screen.getByRole('button', { name: en['schedule.save'] }))
    expect(screen.getByText(en['schedule.selectWeekday'])).toBeTruthy()
    expect(onSubmit).not.toHaveBeenCalled()

    await user.click(screen.getByRole('checkbox', { name: en['schedule.weekday.wed'] }))
    fireEvent.change(screen.getByLabelText(en['schedule.time']), { target: { value: '18:05' } })
    await user.click(screen.getByRole('button', { name: en['schedule.save'] }))
    expect(screen.getByRole('alert').textContent).toContain('服务繁忙')
    expect(screen.getByLabelText<HTMLInputElement>(en['schedule.time']).value).toBe('18:05')

    await user.click(screen.getByRole('button', { name: en['schedule.save'] }))
    expect(onSubmit.mock.calls[1]?.[0].timing).toEqual({
      kind: 'weekly',
      weekly: {
        time: '18:05:00',
        time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        weekdays: [3],
      },
    })
  })

  it('keeps the timing selection when the selected report changes', async () => {
    const user = userEvent.setup()
    const view = form()

    await user.click(screen.getByRole('radio', { name: en['schedule.daily'] }))
    fireEvent.change(screen.getByLabelText(en['schedule.time']), { target: { value: '07:45' } })
    view.rerender(<ScheduleReport {...view.props} report={textReport} />)

    expect(screen.getByLabelText<HTMLInputElement>(en['schedule.time']).value).toBe('07:45')
    expect(screen.getByRole<HTMLInputElement>('radio', { name: en['schedule.daily'] }).checked).toBe(true)
    expect(screen.getByText('订单 ID')).toBeTruthy()
    expect(screen.queryByText('取数周期')).toBeNull()
  })

  it('shows an empty state when no enabled report can be scheduled', () => {
    form({ report: undefined })
    expect(screen.getByText(en['schedule.noReports'])).toBeTruthy()
    expect(screen.queryByRole('button', { name: en['schedule.save'] })).toBeNull()
    expect(screen.getByRole('button', { name: en['form.cancel'] })).toBeTruthy()
  })

  it('shows the local time zone with the device-following note', () => {
    form()
    expect(screen.getAllByText(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC').length).toBeGreaterThan(0)
    expect(screen.getByText(en['schedule.timeZoneSystem'])).toBeTruthy()
  })
})
