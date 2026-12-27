/** Multi-shop configuration Settings section. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { NS, en, zh, type ShopManagementCopyKey } from './locales.ts'
import { createShopManagementModel, type ShopManagementRemote } from './model.ts'
import { ShopManagementPage, type ShopManagementSectionInjected } from './ShopManagementPage.tsx'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Multi-shop Settings page copy. */
    'settings.multiShop': ShopManagementCopyKey
  }
}

/** Services required before the Settings page registers. */
export const inject = ['slots', 'locale', 'remote']

export type { ShopManagementSectionInjected }

/** Browser carrier shape for the generated shop-management Remote. */
interface ShopManagementRemoteCarrier {
  readonly shopManagement?: ShopManagementRemote
}

interface ShopWorkspace {
  startSession(
    workspaceId: undefined,
    options: { readonly prompt: string },
  ): void
}

/**
 * Register the Multi-shop configuration Settings section.
 * @param ctx - browser context with slots, locale, and the mounted Remote.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'shop-management-ui: copy dictionaries')
  const remote = (ctx.remote as ShopManagementRemoteCarrier).shopManagement
  if (remote === undefined) return
  const model = createShopManagementModel(remote)
  const workspace = ctx.get('uiWorkspace') as ShopWorkspace | undefined
  const injected = (): ShopManagementSectionInjected => ({
    hooks: { page: model.store },
    enter: () => model.enter(),
    saveShop: async (request) => {
      const saved = await remote.saveShop(request)
      await model.enter()
      return saved
    },
    deleteShop: async (id) => {
      await remote.deleteShop(id)
      await model.enter()
    },
    startCollection: (shopId) => {
      void remote.resolveCollectionPrompt([shopId]).then((prompt) => {
        workspace?.startSession(undefined, { prompt })
      })
    },
    loginShop: (shopId) => {
      workspace?.startSession(undefined, {
        prompt: [
          'Use the configured independent platform login skill for exactly this shop.',
          'Log in only; do not call platform data queries or collection tools.',
          `shopId: ${JSON.stringify(shopId)}`,
        ].join('\n'),
      })
    },
    saveSchedule: async (request) => {
      const saved = await remote.saveCollectionSchedule(request)
      await model.enter()
      return saved
    },
    rescanChrome: async () => {
      const chrome = await remote.getChrome()
      model.store.set({ ...model.store.getSnapshot(), chrome })
    },
  })
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'multi-shop',
    order: 30,
    label: () => ctx.locale.bind(NS)('nav'),
    locale: NS,
    inject: injected,
  }, ShopManagementPage))
}
