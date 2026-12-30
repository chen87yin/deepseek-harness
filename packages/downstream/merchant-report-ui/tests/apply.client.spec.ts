import { Context, Service } from '@deepseek-ai/cordis'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { MerchantReport } from '@deepseek-ai/dsh-merchant-report/types'
import { describe, expect, it, vi } from 'vitest'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { apply as applyLocale, inject as localeInject } from '@deepseek-ai/dsh-client-locale/client'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots/client'
import { stubConfigForm } from '@deepseek-ai/dsh-client-test-runtime'
import { apply, inject } from '../src/client/index.ts'

const Empty = () => null

class RemoteStub extends Service {
  constructor(ctx: Context) {
    super(ctx, 'remote')
  }
}

describe('report center plugin', () => {
  it('registers its sidebar entry and keyed main page for the plugin lifetime', async () => {
    const ctx = new Context()
    await ctx.plugin(SlotRegistry).await()
    new RemoteStub(ctx)
    ctx.provide('configForms', {
      developerTools: { enabled: createSnapshotStore(true) },
      get: () => stubConfigForm().scope,
    } as never)
    ctx.provide('remote.merchantReport', {
      listReports: vi.fn(async () => ({ ok: true, value: { ok: true, value: [] } })),
      setReportSelected: vi.fn(async () => ({ ok: true, value: { ok: true, value: null } })),
      listShops: vi.fn(async () => ({ ok: true, value: { ok: true, value: [] } })),
      listJobs: vi.fn(async () => ({ ok: true, value: { ok: true, value: {
        records: [], total: 0, pageNumber: 1, pageSize: 20,
      } } })),
    } as never)
    const createSchedule = vi.fn(async () => ({
      ok: true as const,
      value: { id: 'schedule-1', title: 'Scheduled report' },
    }))
    ctx.provide('remote.schedule', { create: createSchedule } as never)
    const selectPanel = vi.fn()
    const startSession = vi.fn()
    ctx.provide('layout', { selectPanel } as never)
    ctx.provide('uiWorkspace', { startSession } as never)
    ctx.provide('sessions', {
      list: { getSnapshot: () => ({ byId: {} }) },
      binding: () => undefined,
    } as never)
    ctx.provide('conversation', { input: { for: vi.fn() } } as never)
    await ctx.plugin({ inject: localeInject, apply: applyLocale }).await()
    const owner = ctx.slots.register({
      name: 'root',
      children: {
        main: { kind: 'keyed', scope: 'root' },
        'sidebar.panellist': { kind: 'list', scope: 'root' },
      },
    } as never, Empty)
    const fiber = ctx.plugin({ inject: [...inject], apply })
    await fiber.await()

    try {
      await vi.waitFor(() => { expect(ctx.slots.entries('main')).toHaveLength(1) })
      expect(ctx.slots.entries('main')[0]?.options.key).toBe('report-center')
      const panel = ctx.slots.entries('sidebar.panellist')[0]
      expect(panel?.options.id).toBe('report-center')
      ctx.locale.setLocale('en')
      expect(resolveSlotLabel(panel?.options.label)).toBe('Report center')
      const injected = ctx.slots.entries('main')[0]?.inject?.()
      if (injected === undefined) throw new Error('missing report center actions')
      const actions = injected as {
        onCreateByChat?: (report?: MerchantReport) => void
        onCreateSchedule?: (request: object) => Promise<{ ok: boolean; scheduleId?: string }>
      }
      expect(actions.onCreateByChat).toBeTypeOf('function')
      if (actions.onCreateByChat === undefined) throw new Error('missing create-by-chat action')
      expect(actions.onCreateSchedule).toBeTypeOf('function')
      if (actions.onCreateSchedule === undefined) throw new Error('missing create-schedule action')
      actions.onCreateByChat()
      expect(startSession).toHaveBeenLastCalledWith(undefined, {
        prompt: 'Please help me create a report. Requirements: ',
        whenDraftExists: 'append',
      })
      ctx.locale.setLocale('zh')
      expect(resolveSlotLabel(panel?.options.label)).toBe('报表中心')
      actions.onCreateByChat()
      expect(startSession).toHaveBeenLastCalledWith(undefined, {
        prompt: '请帮我创建一份报表。需求：',
        whenDraftExists: 'append',
      })
      const report: MerchantReport = {
        id: 'report-1',
        name: '店铺周报',
        description: '汇总经营数据',
        parameterSchema: {
          type: 'object',
          required: ['date_period'],
          properties: {
            date_period: {
              type: 'object',
              title: '取数周期',
              properties: {
                from: { type: 'string', format: 'date' },
                to: { type: 'string', format: 'date' },
              },
            },
          },
        },
        sortOrder: 10,
        selected: true,
      }
      actions.onCreateByChat(report)
      expect(startSession).toHaveBeenLastCalledWith(undefined, {
        prompt: [
          '请通过对话帮我创建这份报表。请先向我确认缺失的店铺和参数。',
          '报表：店铺周报（编号：report-1）',
          '说明：汇总经营数据',
          '参数：',
          '- 取数周期（必填）：日期范围（开始、结束）',
        ].join('\n'),
        whenDraftExists: 'append',
      })
      await expect(actions.onCreateSchedule({
        title: 'Scheduled report',
        prompt: 'Create report',
        timing: { kind: 'daily', daily: { time: '09:00:00', time_zone: 'Asia/Shanghai' } },
        target: { kind: 'new_once' },
      })).resolves.toEqual({ ok: true, scheduleId: 'schedule-1' })
      expect(createSchedule).toHaveBeenCalledOnce()
    } finally {
      await fiber.dispose()
      expect(ctx.slots.entries('main')).toEqual([])
      expect(ctx.slots.entries('sidebar.panellist')).toEqual([])
      owner()
      await ctx.fiber.dispose()
    }
  })
})
