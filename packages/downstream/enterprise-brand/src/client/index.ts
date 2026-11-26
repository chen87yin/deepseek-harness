/** Enterprise product brand occupants for the sidebar and blank-home headline. */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { HeroBrandMark, EnterpriseBrandMark, EnterpriseBrandName } from './Brand.tsx'
import { de, en, es, fr, ja, pt, ru, zh } from './locales.ts'

/** Dictionary namespace owned by this plugin. */
const NS = 'enterprise.brand'

/** Services required by the brand occupants and their localized copy. */
export const inject = ['slots', 'locale']

/**
 * Fill the sidebar and blank-home brand slots.
 * @param ctx - Client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'enterprise-brand: dictionaries')
  ctx.slots.inject('conversation.hero.brand.mark', () => ctx.slots.register({
    name: 'conversation.hero.brand.mark',
  }, HeroBrandMark))
  ctx.slots.inject('sidebar.brand.mark', () =>
    ctx.slots.inject('sidebar.brand.name', function* () {
      yield ctx.slots.register({ name: 'sidebar.brand.mark' }, EnterpriseBrandMark)
      yield ctx.slots.register({ name: 'sidebar.brand.name', locale: NS }, EnterpriseBrandName)
    }))
}
