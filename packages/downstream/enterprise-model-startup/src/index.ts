/** Startup synchronization plugin for an enterprise model provider. */
import type { Context } from '@deepseek-ai/cordis'
import { awaitEnterpriseModelCatalog } from './startup.ts'

/** Services whose readiness this startup row synchronizes. */
export const inject = ['enterpriseModelGateway', 'llm']

/**
 * Start one bounded enterprise model-provider synchronization after profile services mount.
 * @param ctx - Host application context.
 */
export function apply(ctx: Context): void {
  const projectDir = ctx.dshHomePath?.('profiles', 'desktop')
  void awaitEnterpriseModelCatalog(ctx, projectDir === undefined ? {} : { projectDir })
}
