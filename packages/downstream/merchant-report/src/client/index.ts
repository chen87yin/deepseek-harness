/** Browser half that mounts the merchant report Remote namespace. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import remote from '@deepseek-ai/dsh-merchant-report/remote'
import { mountMerchantReportRemote } from './mount.ts'

/** Required Client services. */
export const inject = ['remote']

/**
 * Mount the generated merchant report Remote contribution.
 * @param ctx - Client plugin context.
 * @returns a disposer that withdraws the contribution.
 */
export async function apply(ctx: Context): Promise<() => Promise<void>> {
  return await mountMerchantReportRemote(ctx, remote)
}
