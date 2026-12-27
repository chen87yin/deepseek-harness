import { Context, Service } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { apply, inject } from '../src/client/index.ts'

class RemoteStub extends Service {
  constructor(ctx: Context) {
    super(ctx, 'remote')
  }
}

describe('shop management settings plugin', () => {
  it('registers one Multi-shop configuration Settings section', async () => {
    const ctx = new Context()
    await ctx.plugin(SlotRegistry).await()
    const locale = new LocaleRuntime(ctx)
    locale.setLocale('zh')
    ctx.provide('locale', locale)
    new RemoteStub(ctx)
    ctx.provide('remote.shopManagement', {
      getState: async () => ({ ok: true, value: { shops: [], schedule: null } }),
      saveShop: async () => ({ ok: true, value: undefined }),
      deleteShop: async () => ({ ok: true, value: undefined }),
      inspectLoginStatuses: async () => ({ ok: true, value: {} }),
      resolveCollectionPrompt: async () => ({ ok: true, value: 'prompt' }),
      saveCollectionSchedule: async () => ({ ok: true, value: undefined }),
      getChrome: async () => ({ ok: true, value: { installed: false } }),
    } as never)
    const owner = ctx.slots.register({
      name: 'root',
      children: { 'settings.section': { kind: 'list', scope: 'root' } },
    } as never, () => null)

    const fiber = ctx.plugin({ inject: [...inject], apply })
    await fiber.await()

    try {
      const entries = ctx.slots.entries('settings.section').filter(entry => entry.options.id === 'multi-shop')
      expect(entries).toHaveLength(1)
      expect(entries[0]?.options).toMatchObject({ id: 'multi-shop', order: 30 })
      expect(resolveSlotLabel(entries[0]?.options.label)).toBe('多店配置')
      locale.setLocale('en')
      expect(resolveSlotLabel(entries[0]?.options.label)).toBe('Multi-shop configuration')
      const entry = entries[0] as {
        readonly inject?: () => { readonly hooks: { readonly page: unknown } }
      } | undefined
      const face = entry?.inject?.()
      expect(face?.hooks.page).toBeTruthy()
    } finally {
      await fiber.dispose()
      expect(ctx.slots.entries('settings.section')).toEqual([])
      owner()
      await ctx.fiber.dispose()
    }
  })
})
