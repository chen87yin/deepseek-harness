/** Browser half that mounts the shop-management Remote namespace. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import remote from '@deepseek-ai/dsh-shop-management/remote'
import { mountShopManagementRemote } from './mount.ts'

/** Required Client services. */
export const inject = ['remote']

/**
 * Mount the generated shop-management Remote contribution.
 * @param ctx - Client runtime carrying the typed Remote service.
 * @returns a disposer that withdraws the contribution.
 */
export async function apply(ctx: Context): Promise<() => Promise<void>> {
  return await mountShopManagementRemote(ctx, remote)
}
