/** Downstream generated-video attachment vocabulary. */
import type { FileAttachmentRef } from '@deepseek-ai/dsh-attachment'

/** Generated video container formats accepted for durable display. */
export type VideoMediaType = 'video/mp4' | 'video/webm'

/** Verbatim generated video bytes with the media type proven by the producer. */
export interface VideoAttachmentRef extends FileAttachmentRef {
  /** Video container format verified from the generated result. */
  mediaType: VideoMediaType
}
