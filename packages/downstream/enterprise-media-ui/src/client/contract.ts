/** Slot contracts owned by downstream generated-media presentation. */
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type {
  MessageImageLoader, MessageImageSource,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { VideoAttachmentRef } from '@deepseek-ai/dsh-enterprise-media'

/** Durable generated-video loader with an optional synchronous cache read. */
export type GeneratedVideoLoader = ((attachment: VideoAttachmentRef) => Promise<string>) & {
  peek?: (attachment: VideoAttachmentRef) => string | undefined
}

/** Owner currency of the generated-image gallery. */
export interface GeneratedImagesOwnerProps {
  readonly images: readonly MessageImageSource[]
  readonly loadImage: MessageImageLoader
  readonly align: 'start' | 'end'
}

/** Owner currency of the generated-video gallery. */
export interface GeneratedVideosOwnerProps {
  readonly videos: readonly VideoAttachmentRef[]
  readonly loadVideo: GeneratedVideoLoader
  readonly align: 'start' | 'end'
}

/** Exported attachment type re-used by tests and owners. */
export type { ImageAttachmentRef }

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface SlotMap {
    /** Generated-image child: references and the authorized image loader. */
    'tool.call.generated-images': {
      kind: 'single'
      scope: 'session'
      owner: GeneratedImagesOwnerProps
    }
    /** Generated-video child: references and the authenticated stream loader. */
    'tool.call.generated-videos': {
      kind: 'single'
      scope: 'session'
      owner: GeneratedVideosOwnerProps
    }
  }
}
