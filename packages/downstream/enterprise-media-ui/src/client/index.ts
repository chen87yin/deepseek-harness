/** Downstream generated media node, Tool rows, and media galleries. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { generatedImageToolview } from './tool/toolviews/generated-image-row.tsx'
import { generatedVideoToolview } from './tool/toolviews/generated-video-row.tsx'
import { generatedMediaNode } from './tool/generated-media-node.tsx'
import { GeneratedImages } from './GeneratedImages.tsx'
import { MessageVideos } from './MessageVideos.tsx'
import { dictionaries, NS } from './locale.ts'

/** Services required by the downstream presentation registrations. */
export const inject = ['slots', 'locale']

/**
 * Register the generated-media Conversation node, Tool rows, and media children.
 * @param ctx - Client root context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, {
    zh: dictionaries.zh,
    en: dictionaries.en,
    ja: dictionaries.ja,
    es: dictionaries.es,
    fr: dictionaries.fr,
    de: dictionaries.de,
    ru: dictionaries.ru,
    pt: dictionaries.pt,
  }), 'enterprise-media-ui: dictionaries')
  ctx.plugin(generatedImageToolview)
  ctx.plugin(generatedVideoToolview)
  ctx.plugin(generatedMediaNode)
  ctx.slots.inject('tool.call.generated-images', () => ctx.slots.register({
    name: 'tool.call.generated-images',
    locale: NS,
  }, GeneratedImages))
  ctx.slots.inject('tool.call.generated-videos', () => ctx.slots.register({
    name: 'tool.call.generated-videos',
    locale: NS,
  }, MessageVideos))
}
