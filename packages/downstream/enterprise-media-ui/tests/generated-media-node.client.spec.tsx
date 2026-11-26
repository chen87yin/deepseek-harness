// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import type { AttachmentId, ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { VideoAttachmentRef } from '@deepseek-ai/dsh-enterprise-media'
import type { ChatNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ConversationMatch, ConversationNodeContext } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import {
  createToolResultMessage, type ContentBlock, type ToolCallId,
} from '@deepseek-ai/dsh-llm'
import type { SessionEvent } from '@deepseek-ai/dsh-session/types'
import { SessionSeq } from '@deepseek-ai/dsh-session/types'
import { dictionaries } from '../src/client/locale.ts'
import {
  GeneratedMediaResult, generatedMediaDefinition, generatedVideoUrl, type GeneratedMediaResultData,
} from '../src/client/tool/generated-media-node.tsx'

afterEach(cleanup)

const image: ImageAttachmentRef = {
  attachmentId: brandString<AttachmentId>(`sha256:${'a'.repeat(64)}`),
  mediaType: 'image/png',
  bytes: 68,
  width: 1024,
  height: 1024,
  name: 'generated-image-1.png',
}

const video: VideoAttachmentRef = {
  attachmentId: brandString<AttachmentId>(`sha256:${'b'.repeat(64)}`),
  mediaType: 'video/mp4',
  bytes: 128,
  name: 'generated-video-1.mp4',
}

function resultEvent(
  content: readonly ContentBlock[],
  meta?: SessionEvent<'tool/result'>['data']['meta'],
): SessionEvent<'tool/result'> {
  const callId = brandString<ToolCallId>('generated-call')
  return {
    type: 'tool/result',
    seq: SessionSeq(2),
    time: 2,
    surfaceOp: 'append',
    data: {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId, content, isError: false }),
      ...meta === undefined ? {} : { meta },
    },
  }
}

function context(
  event: SessionEvent<'tool/result'>,
  state?: GeneratedMediaResultData,
): ConversationNodeContext<GeneratedMediaResultData> {
  const start = {
    event,
    role: 'start',
    location: { kind: 'session' },
  } satisfies ConversationMatch
  return {
    key: 'chat:generated-media:generated-call',
    kind: 'generated-media',
    id: 'generated-call',
    matches: [start],
    start,
    state,
    current: new Map(),
  }
}

describe('generatedMediaDefinition', () => {
  it('builds a deployment-relative authenticated URL for a generated video', () => {
    const url = new URL(generatedVideoUrl(video, 'https://host/tools/dsh/'))
    expect(url.pathname).toBe('/tools/dsh/api/enterprise-media')
    expect(url.searchParams.get('id')).toBe(String(video.attachmentId))
    expect(url.searchParams.get('name')).toBe(video.name)
    expect(url.searchParams.get('bytes')).toBe(String(video.bytes))
    expect(url.searchParams.get('mediaType')).toBe(video.mediaType)
  })

  it('creates a content node outside the Tool process group for generated images', () => {
    const event = resultEvent(
      [{ type: 'image', attachment: image }],
      { model: 'image-model', prompt: 'A red square', size: '1024x1024' },
    )
    expect(generatedMediaDefinition.match(event)).toEqual({ id: 'generated-call', role: 'start' })
    const state = generatedMediaDefinition.start(context(event), {
      event,
      role: 'start',
      location: { kind: 'session' },
    }, { previous: () => undefined })
    expect(state).toEqual({
      type: 'image',
      model: 'image-model',
      size: '1024x1024',
      images: [{ attachment: image }],
    })
    expect(generatedMediaDefinition.buildViewNode?.(context(event, state))).toMatchObject({
      kind: 'generated-media',
      anchorSeq: 2,
      groupTree: 'turn',
      data: state,
    })
  })

  it('recognizes generated video and declines non-media results', () => {
    const event = resultEvent(
      [
        { type: 'text', text: 'Generated 1 video.' },
        { type: 'file', attachment: video },
      ],
      {
        model: 'video-model',
        prompt: 'A red ball',
        seconds: 2,
        videos: [{
          attachmentId: String(video.attachmentId),
          mediaType: video.mediaType,
          bytes: video.bytes,
          name: video.name,
        }],
      },
    )
    expect(generatedMediaDefinition.match(event)).toEqual({ id: 'generated-call', role: 'start' })
    expect(generatedMediaDefinition.match(resultEvent(
      [{ type: 'text', text: 'plain output' }],
      { path: '/tmp/output.txt' },
    ))).toBeNull()
  })
})

describe('GeneratedMediaResult', () => {
  const t = makeTranslate(dictionaries.zh, commonZh)
  const renderSlot = vi.fn((name: string) => <div data-slot={name} />)
  const loadImage = vi.fn(async () => 'blob:image')
  const loadVideo = vi.fn(async () => 'blob:video')

  function node(data: GeneratedMediaResultData): Extract<ChatNode, { kind: 'generated-media' }> {
    return {
      key: 'generated-media',
      kind: 'generated-media',
      id: 'generated-call',
      target: 'chat',
      anchorSeq: 2,
      location: { kind: 'session' },
      visibility: 'visible',
      groupTree: 'turn',
      data,
    }
  }

  it('renders generated image content without the Tool row or prompt duplicate', () => {
    const view = render(<GeneratedMediaResult
      node={node({
        type: 'image', model: 'image-model', size: '1024x1024',
        images: [{ attachment: image }],
      })}
      loadImage={loadImage}
      loadVideo={loadVideo}
      renderSlot={renderSlot}
      SessionProvider={({ children }) => <>{children}</>}
      t={t}
    />)
    expect(renderSlot).toHaveBeenCalledWith('tool.call.generated-images', {
      images: [{ attachment: image }],
      loadImage,
      align: 'start',
    })
    expect(view.container.querySelector('[data-generated-media="image"]')).not.toBeNull()
    expect(view.container.textContent).toBe('image-model · 1024x1024')
    expect(view.container.querySelector('[data-tool]')).toBeNull()
  })

  it('renders generated video content and duration', () => {
    const view = render(<GeneratedMediaResult
      node={node({
        type: 'video', model: 'video-model', size: '832*480', seconds: 2,
        videos: [video],
      })}
      loadImage={loadImage}
      loadVideo={loadVideo}
      renderSlot={renderSlot}
      SessionProvider={({ children }) => <>{children}</>}
      t={t}
    />)
    expect(renderSlot).toHaveBeenCalledWith('tool.call.generated-videos', {
      videos: [video],
      loadVideo,
      align: 'start',
    })
    expect(view.container.querySelector('[data-generated-media="video"]')).not.toBeNull()
    expect(view.container.textContent).toBe('video-model · 832*480 · 2s')
  })
})
