/** Multi-shop configuration Settings section. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import { NS, en, zh, type ShopManagementCopyKey } from './locales.ts'
import { createShopManagementModel, type ShopManagementRemote } from './model.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Multi-shop Settings page copy. */
    'settings.multiShop': ShopManagementCopyKey
  }
}

/** Services required before the Settings page registers. */
export const inject = ['slots', 'locale', 'remote']

/** Injected face consumed by the placeholder section and Task 6 controls. */
export interface ShopManagementSectionInjected {
  readonly hooks: { readonly page: ReturnType<typeof createShopManagementModel>['store'] }
  enter(): Promise<void>
}

/** Browser carrier shape for the generated shop-management Remote. */
interface ShopManagementRemoteCarrier {
  readonly shopManagement?: ShopManagementRemote
}

/**
 * Register the Multi-shop configuration Settings section.
 * @param ctx - browser context with slots, locale, and the mounted Remote.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'shop-management-ui: copy dictionaries')
  const carrier = ctx.remote as unknown as ShopManagementRemoteCarrier
  const remote = carrier.shopManagement
  if (remote === undefined) return
  const model = createShopManagementModel(remote)
  const injected = (): ShopManagementSectionInjected => ({
    hooks: { page: model.store },
    enter: () => model.enter(),
  })
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'multi-shop',
    order: 30,
    label: () => ctx.locale.bind(NS)('nav'),
    locale: NS,
    inject: injected,
  }, () => null))
}
