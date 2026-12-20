import { Context, Service } from '@deepseek-ai/cordis'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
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
    ctx.provide('layout', { selectPanel: vi.fn() } as never)
    ctx.provide('uiWorkspace', { startSession: vi.fn() } as never)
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
      ctx.locale.setLocale('zh')
      expect(resolveSlotLabel(panel?.options.label)).toBe('报表中心')
    } finally {
      await fiber.dispose()
      expect(ctx.slots.entries('main')).toEqual([])
      expect(ctx.slots.entries('sidebar.panellist')).toEqual([])
      owner()
      await ctx.fiber.dispose()
    }
  })
})
