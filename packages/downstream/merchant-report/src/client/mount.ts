/** Mount the generated merchant report Remote contribution. */

import type { TypertRemoteContribution } from '@deepseek-ai/dsh-typert-protocol'

/** The subset of a Client runtime required to mount one Remote contribution. */
export interface MerchantReportRemoteContext {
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
 * Mount the merchant report Remote for the plugin lifetime.
 * @param ctx - Client runtime carrying the typed Remote service.
 * @param contribution - generated merchant report descriptors.
 * @returns the generated contribution disposer.
 */
export async function mountMerchantReportRemote(
  ctx: MerchantReportRemoteContext,
  contribution: TypertRemoteContribution,
): Promise<() => Promise<void>> {
  return await ctx.remote.$mount(contribution)
}
