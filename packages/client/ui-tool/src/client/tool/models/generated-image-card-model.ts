/** Pure generated-image card derivation from persisted result metadata and image blocks. */
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { ToolResultNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ToolCallBlock } from './tool-call-model.ts'
import { imageReferences } from './image-card-model.ts'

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
