import { describe, expect, it } from 'vitest'
import {
  buildScheduledReportRequest,
  validScheduleTime,
} from '../src/client/schedule-report-model.ts'

const report = {
  id: 'report-1',
  name: '店铺周报',
  description: 'Weekly report',
  parameterSchema: { type: 'object' },
  sortOrder: 1,
  selected: true,
} as const

const shop = {
  id: 'shop-1',
  name: '南窗物香氛旗舰店',
  status: 'ENABLED',
  platforms: ['online'],
} as const

describe('scheduled report request model', () => {
  it('builds a daily new-conversation task with exact report, shop, and parameters', () => {
    const request = buildScheduledReportRequest({
      report,
      shop,
      parameters: { date_period: { from: '2026-12-01', to: '2026-12-07' } },
      timing: { frequency: 'daily', time: '09:30', weekdays: [1], timeZone: 'Asia/Shanghai' },
      title: '定时报表：店铺周报 · 南窗物香氛旗舰店',
    })

    expect(request).toMatchObject({
      title: '定时报表：店铺周报 · 南窗物香氛旗舰店',
      timing: { kind: 'daily', daily: { time: '09:30:00', time_zone: 'Asia/Shanghai' } },
      target: { kind: 'new_once' },
    })
    expect(request.prompt).toContain('reportId: "report-1"')
    expect(request.prompt).toContain('shopId: "shop-1"')
    expect(request.prompt).toContain('parameters: {"date_period":{"from":"2026-12-01","to":"2026-12-07"}}')
    expect(request.prompt).toContain('Every occurrence must prepare a fresh request')
  })

  it('sorts weekly days and normalizes the time to seconds', () => {
    const request = buildScheduledReportRequest({
      report,
      shop,
      parameters: {},
      timing: { frequency: 'weekly', time: '18:05', weekdays: [5, 1, 3], timeZone: 'Europe/Berlin' },
      title: 'Weekly report',
    })
    expect(request.timing).toEqual({
      kind: 'weekly',
      weekly: { time: '18:05:00', time_zone: 'Europe/Berlin', weekdays: [1, 3, 5] },
    })
  })

  it('validates local times and bounds titles to the Schedule service limit', () => {
    expect(validScheduleTime('00:00')).toBe(true)
    expect(validScheduleTime('23:59')).toBe(true)
    expect(validScheduleTime('24:00')).toBe(false)
    expect(validScheduleTime('9:00')).toBe(false)

    const request = buildScheduledReportRequest({
      report,
      shop,
      parameters: {},
      timing: { frequency: 'daily', time: '09:00', weekdays: [], timeZone: 'UTC' },
      title: '报'.repeat(130),
    })
    expect(Array.from(request.title)).toHaveLength(120)
  })
})
