/** Pure generated-video card derivation from persisted result metadata. */
import type { AttachmentId } from '@deepseek-ai/dsh-attachment'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ToolResultNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ToolCallBlock } from '@deepseek-ai/dsh-client-ui-tool/src/client/tool/models/tool-call-model.ts'
import type { VideoAttachmentRef } from '@deepseek-ai/dsh-enterprise-media'

/** One settled generate_video result rendered with its request facts. */
export interface GeneratedVideoCardModel {
  readonly model: string
  readonly prompt: string
  readonly size?: string
  readonly seconds?: number
  readonly videos: readonly VideoAttachmentRef[]
}

interface GeneratedVideoMeta {
  readonly model: string
  readonly prompt: string
  readonly size?: string
  readonly seconds?: number
  readonly videos: readonly VideoAttachmentRef[]
}

function video(value: unknown): VideoAttachmentRef | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { attachmentId, mediaType, bytes, name } = value as Record<string, unknown>
  if (typeof attachmentId !== 'string' || attachmentId === '') return null
  if (mediaType !== 'video/mp4' && mediaType !== 'video/webm') return null
  if (typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes < 0) return null
  if (typeof name !== 'string' || name === '') return null
  return {
    attachmentId: brandString<AttachmentId>(attachmentId),
    mediaType,
    bytes,
    name,
  }
}

function generatedVideoMeta(value: unknown): GeneratedVideoMeta | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { model, prompt, size, seconds, videos } = value as Record<string, unknown>
  if (typeof model !== 'string' || model === '' || typeof prompt !== 'string' || !Array.isArray(videos)) return null
  if (size !== undefined && (typeof size !== 'string' || size === '')) return null
  if (seconds !== undefined && (typeof seconds !== 'number' || !Number.isSafeInteger(seconds))) return null
  const parsed = videos.map(video)
  if (parsed.length === 0 || parsed.some((entry): entry is null => entry === null)) return null
  return {
    model,
    prompt,
    videos: parsed as VideoAttachmentRef[],
    ...(size === undefined ? {} : { size }),
    ...(seconds === undefined ? {} : { seconds }),
  }
}

/**
 * Derive generated-video material from one successful result.
 * @param content - result content blocks.
 * @param metaValue - persisted result metadata.
 * @returns replayable video material, or null for malformed or non-video results.
 */
export function generatedVideoResult(
  content: ToolResultNode['content'],
  metaValue: unknown,
): GeneratedVideoCardModel | null {
  if (!content.some(block => block.type === 'file')
    || content.some(block => block.type !== 'text' && block.type !== 'file')) return null
  return generatedVideoMeta(metaValue)
}

/**
 * Derive a generated-video card from one settled tool result.
 * @param block - current tool-call stage.
 * @returns replayable video material, or null for running, failed, or malformed calls.
 */
export function generatedVideoCardModel(block: ToolCallBlock): GeneratedVideoCardModel | null {
  if (!('kind' in block) || block.isError || block.call?.name !== 'generate_video') return null
  return generatedVideoResult(block.content, block.meta)
}
