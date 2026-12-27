/** Mount the generated shop-management Remote contribution. */

import type { TypertRemoteContribution } from '@deepseek-ai/dsh-typert-protocol'

/** The subset of a Client runtime required to mount one Remote contribution. */
export interface ShopManagementRemoteContext {
  readonly remote: {
    /**
     * Mount one generated contribution.
     * @param contribution - generated remote descriptors.
     * @returns the contribution disposer.
     */
    $mount(contribution: TypertRemoteContribution): Promise<() => Promise<void>>
  }
}

/**
 * Mount the shop-management Remote for the plugin lifetime.
 * @param ctx - Client runtime carrying the typed Remote service.
 * @param contribution - generated shop-management descriptors.
 * @returns the generated contribution disposer.
 */
export async function mountShopManagementRemote(
  ctx: ShopManagementRemoteContext,
  contribution: TypertRemoteContribution,
): Promise<() => Promise<void>> {
  return await ctx.remote.$mount(contribution)
}
