/** Generated media shown as conversation content after its Tool call settles. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { ConversationNodeDefinition } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {
  ChatNodeViewProps, ToolResultNode,
} from '@deepseek-ai/dsh-client-ui-chat/client'
import type {
  InjectFace, PropsLocale, PropsRenderSlots, SessionProviderComponent,
} from '@deepseek-ai/dsh-client-ui-slots/client'
import { isAppendSurfaceEvent } from '@deepseek-ai/dsh-session/types'
import type { VideoAttachmentRef } from '@deepseek-ai/dsh-enterprise-media'
import type { GeneratedVideoLoader } from '../contract.ts'
import { NS } from '../locale.ts'
import {
  generatedImageResult, type GeneratedImageCardModel,
} from './models/generated-image-card-model.ts'
import {
  generatedVideoResult, type GeneratedVideoCardModel,
} from './models/generated-video-card-model.ts'
import css from './GeneratedMediaNode.module.css'

/** Renderer-only media result, separate from the Tool call that produced it. */
export type GeneratedMediaResultData =
  | {
    readonly type: 'image'
    readonly model: string
    readonly size?: string
    readonly images: GeneratedImageCardModel['images']
  }
  | {
    readonly type: 'video'
    readonly model: string
    readonly size?: string
    readonly seconds?: number
    readonly videos: GeneratedVideoCardModel['videos']
  }

declare module '@deepseek-ai/dsh-client-ui-chat/client' {
  interface ChatNodeDataMap {
    /** Settled generated image or video content placed outside the Tool process group. */
    'generated-media': GeneratedMediaResultData
  }
}

function resultData(
  content: ToolResultNode['content'],
  meta: unknown,
): GeneratedMediaResultData | null {
  const image = generatedImageResult(content, meta)
  if (image !== null) {
    return {
      type: 'image',
      model: image.model,
      images: image.images,
      ...image.size === undefined ? {} : { size: image.size },
    }
  }
  const video = generatedVideoResult(content, meta)
  if (video !== null) {
    return {
      type: 'video',
      model: video.model,
      videos: video.videos,
      ...video.size === undefined ? {} : { size: video.size },
      ...video.seconds === undefined ? {} : { seconds: video.seconds },
    }
  }
  return null
}

/** Derive display media from one settled Tool result. */
export const generatedMediaDefinition: ConversationNodeDefinition<GeneratedMediaResultData> = {
  kind: 'generated-media',
  target: 'chat',
  match: (event) => {
    if (event.type !== 'tool/result' || !isAppendSurfaceEvent(event)) return null
    const data = resultData(event.data.message.content, event.data.meta)
    return data === null ? null : { id: String(event.data.message.source.callId), role: 'start' }
  },
  start: (_context, match) => {
    if (match.event.type !== 'tool/result') throw /* plain-error: Conversation node start only accepts a matched tool/result event. */ new Error('generated-media start requires tool/result')
    const data = resultData(match.event.data.message.content, match.event.data.meta)
    if (data === null) throw /* plain-error: A matched generated-media node requires supported media output. */ new Error('generated-media start requires supported media output')
    return data
  },
  update: context => context.state,
  buildViewNode: (context) => {
    if (context.start === undefined || context.state === undefined) return null
    return {
      key: context.key,
      kind: 'generated-media',
      id: context.id,
      target: 'chat',
      anchorSeq: context.start.event.seq,
      location: context.start.location,
      visibility: 'visible',
      groupTree: 'turn',
      data: context.state,
    }
  },
}

/** Presentation inputs for one separated generated-media result. */
export type GeneratedMediaResultProps =
  Pick<ChatNodeViewProps<'generated-media'>, 'node' | 'loadImage'>
  & PropsRenderSlots<'tool.call.generated-images' | 'tool.call.generated-videos'>
  & PropsLocale<'enterprise.media'>
  & InjectFace<{ readonly loadVideo: GeneratedVideoLoader }>
  & { readonly SessionProvider: SessionProviderComponent }

function caption(data: GeneratedMediaResultData): string {
  const parts = [
    data.model,
    ...data.size === undefined ? [] : [data.size],
    ...data.type === 'video' && data.seconds !== undefined ? [`${String(data.seconds)}s`] : [],
  ]
  return parts.join(' · ')
}

/**
 * Build the authenticated streaming URL for one generated video.
 * @param video - durable generated-video reference.
 * @param base - current application document base.
 * @returns the deployment-relative enterprise-media route.
 */
export function generatedVideoUrl(video: VideoAttachmentRef, base = document.baseURI): string {
  const url = new URL('api/enterprise-media', base)
  url.searchParams.set('id', String(video.attachmentId))
  url.searchParams.set('name', video.name)
  url.searchParams.set('bytes', String(video.bytes))
  url.searchParams.set('mediaType', video.mediaType)
  return url.href
}

/**
 * Render only the settled generated media and its compact model facts.
 * @param props - durable media node, authorized image/video loaders, child slots, and locale.
 * @returns generated image gallery or video player outside the Tool call row.
 */
export function GeneratedMediaResult({
  node, loadImage, loadVideo, renderSlot, t,
}: GeneratedMediaResultProps) {
  const data = node.data
  return (
    <figure
      className={css.root}
      data-generated-media={data.type}
      aria-label={t(data.type === 'image' ? 'tool.title.generateImage' : 'tool.title.generateVideo')}
    >
      {data.type === 'image'
        ? renderSlot('tool.call.generated-images', {
          images: data.images,
          loadImage,
          align: 'start',
        })
        : renderSlot('tool.call.generated-videos', {
          videos: data.videos,
          loadVideo,
          align: 'start',
        })}
      <figcaption className={css.caption}>{caption(data)}</figcaption>
    </figure>
  )
}

/** Register the separated media result node and its authorized child slots. */
export const generatedMediaNode = {
  name: 'generated-media-node',
  inject: ['slots', 'uiConversation'],
  /**
   * Register the Definition and Chat renderer.
   * @param ctx - Tool client context.
   */
  apply(ctx: Context): void {
    ctx.uiConversation.events.register(generatedMediaDefinition)
    ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
      name: 'conversation.chat.node',
      key: 'generated-media',
      locale: NS,
      children: {
        'tool.call.generated-images': { kind: 'single', scope: 'session' },
        'tool.call.generated-videos': { kind: 'single', scope: 'session' },
      },
      inject: () => ({
        loadVideo: Object.assign(
          (video: VideoAttachmentRef) => Promise.resolve(generatedVideoUrl(video)),
          { peek: (video: VideoAttachmentRef) => generatedVideoUrl(video) },
        ),
      }),
    }, GeneratedMediaResult))
  },
}
