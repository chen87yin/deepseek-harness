/** Pure generated-image card derivation from persisted result metadata and image blocks. */
import type { ImageAttachmentRef, ImageMediaType } from '@deepseek-ai/dsh-attachment'
import type { ToolResultNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ToolCallBlock } from '@deepseek-ai/dsh-client-ui-tool/src/client/tool/models/tool-call-model.ts'

/** One settled generate_image result rendered as a gallery with its request facts. */
export interface GeneratedImageCardModel {
  readonly model: string
  readonly prompt: string
  readonly size?: string
  readonly images: readonly { readonly attachment: ImageAttachmentRef }[]
}

interface GeneratedImageMeta {
  readonly model: string
  readonly prompt: string
  readonly size?: string
}

const IMAGE_MEDIA_TYPES: ReadonlySet<ImageMediaType> = new Set([
  'image/png', 'image/jpeg', 'image/webp', 'image/gif',
])

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function imageReferences(content: readonly unknown[]): ImageAttachmentRef[] | null {
  const refs: ImageAttachmentRef[] = []
  for (const part of content) {
    if (typeof part !== 'object' || part === null) continue
    const { type, attachment } = part as { type?: unknown; attachment?: unknown }
    if (type !== 'image') continue
    if (typeof attachment !== 'object' || attachment === null || Array.isArray(attachment)) return null
    const {
      attachmentId, mediaType, bytes, width, height, name, originalDimensions,
    } = attachment as Record<string, unknown>
    if (typeof attachmentId !== 'string' || attachmentId === '') return null
    if (typeof mediaType !== 'string' || !IMAGE_MEDIA_TYPES.has(mediaType as ImageMediaType)) return null
    if (!positiveInteger(bytes) || !positiveInteger(width) || !positiveInteger(height)) return null
    if (name !== undefined && typeof name !== 'string') return null
    let inputDimensions: ImageAttachmentRef['originalDimensions']
    if (originalDimensions !== undefined) {
      if (typeof originalDimensions !== 'object' || originalDimensions === null
        || Array.isArray(originalDimensions)) return null
      const { width: inputWidth, height: inputHeight } = originalDimensions as Record<string, unknown>
      if (!positiveInteger(inputWidth) || !positiveInteger(inputHeight)) return null
      inputDimensions = { width: inputWidth, height: inputHeight }
    }
    refs.push({
      attachmentId: attachmentId as ImageAttachmentRef['attachmentId'],
      mediaType: mediaType as ImageMediaType,
      bytes,
      width,
      height,
      ...name === undefined ? {} : { name },
      ...inputDimensions === undefined ? {} : { originalDimensions: inputDimensions },
    })
  }
  return refs.length > 0 ? refs : null
}

function generatedImageMeta(value: unknown): GeneratedImageMeta | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { model, prompt, size } = value as Record<string, unknown>
  if (typeof model !== 'string' || model === '' || typeof prompt !== 'string') return null
  if (size !== undefined && (typeof size !== 'string' || size === '')) return null
  return { model, prompt, ...(size === undefined ? {} : { size }) }
}

/**
 * Derive generated-image material from one successful result.
 * @param content - result content blocks.
 * @param metaValue - persisted result metadata.
 * @returns replayable gallery material, or null for malformed or non-image results.
 */
export function generatedImageResult(
  content: ToolResultNode['content'],
  metaValue: unknown,
): GeneratedImageCardModel | null {
  const meta = generatedImageMeta(metaValue)
  if (meta === null) return null
  const parts: readonly unknown[] = content
  if (parts.some(part => typeof part !== 'object' || part === null
    || !('type' in part) || (part.type !== 'text' && part.type !== 'image'))) return null
  const refs = imageReferences(parts)
  if (refs === null) return null
  return {
    ...meta,
    images: refs.map(attachment => ({ attachment })),
  }
}

/**
 * Derive a generated-image card from one settled tool result.
 * @param block - current tool-call stage.
 * @returns replayable gallery material, or null for running, failed, or malformed calls.
 */
export function generatedImageCardModel(block: ToolCallBlock): GeneratedImageCardModel | null {
  if (!('kind' in block) || block.isError || block.call?.name !== 'generate_image') return null
  return generatedImageResult(block.content, block.meta)
}
