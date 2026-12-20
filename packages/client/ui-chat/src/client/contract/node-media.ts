/** Durable image references resolvable from canonical attachment object paths. */
import type { AttachmentId, ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ChatConversationViewNode, ChatNode } from './chat-nodes.ts'

const STORED_IMAGE_OBJECT = /[/\\]attachments[/\\]v1[/\\]objects[/\\][a-f0-9]{2}[/\\]([a-f0-9]{64})$/iu

function toolImage(
  root: Extract<ChatNode, { kind: 'tool-call' }>['data']['root'],
  attachmentId: string,
): ImageAttachmentRef | undefined {
  if ('kind' in root) {
    for (const block of root.content) {
      if (block.type === 'image' && String(block.attachment.attachmentId) === attachmentId) return block.attachment
    }
  }
  for (const child of root.subCalls) {
    const found = toolImage(child, attachmentId)
    if (found !== undefined) return found
  }
  return undefined
}

function isMediaChatNode(node: ChatConversationViewNode):
  node is Extract<ChatNode, { kind: 'assistant-step' | 'tool-call' }> {
  return node.kind === 'assistant-step' || node.kind === 'tool-call'
}

/**
 * Resolve an image attachment from a local attachment-object path already present in this Session.
 * The match requires both the canonical object layout and a durable image reference in a Chat
 * Node; the path alone never authorizes or guesses a media type.
 * @param nodes - materialized Chat Nodes visible to the active Session view.
 * @param path - absolute local path requested by a file mention.
 * @returns the matching durable image reference, or undefined when the path is not a stored image.
 */
export function imageAttachmentForStoredObject(
  nodes: Iterable<ChatConversationViewNode>,
  path: string,
): ImageAttachmentRef | undefined {
  const digest = STORED_IMAGE_OBJECT.exec(path)?.[1]
  if (digest === undefined) return undefined
  const attachmentId = brandString<AttachmentId>(`sha256:${digest.toLowerCase()}`)
  for (const node of nodes) {
    if (!isMediaChatNode(node)) continue
    if (node.kind === 'assistant-step') {
      for (const block of node.data.blocks) {
        if (block.kind === 'image' && String(block.attachment.attachmentId) === attachmentId) return block.attachment
      }
      continue
    }
    const found = toolImage(node.data.root, attachmentId)
    if (found !== undefined) return found
  }
  return undefined
}
