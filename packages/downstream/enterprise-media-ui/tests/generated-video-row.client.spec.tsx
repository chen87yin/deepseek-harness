// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import type { AttachmentId } from '@deepseek-ai/dsh-attachment'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { VideoAttachmentRef } from '@deepseek-ai/dsh-enterprise-media'
import type { SessionListState, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import type { ToolResultNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import { useDisclosure } from '@deepseek-ai/dsh-client-ui-chat/src/client/chat/use-disclosure.ts'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { bindSnapshotSelector, contextMenuHook, makeTranslate, responsiveHooks, themeHooks } from '@deepseek-ai/dsh-client-test-runtime'
import type { MessageImageLoader } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { PartialArguments } from '@deepseek-ai/dsh-util-values'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { dictionaries } from '../src/client/locale.ts'
import { generatedVideoCardModel, generatedVideoResult } from '../src/client/tool/models/generated-video-card-model.ts'
import { GeneratedVideoRow, generatedVideoToolview } from '../src/client/tool/toolviews/generated-video-row.tsx'

afterEach(cleanup)

const SID = 'generated-video-session' as SessionId
const t: PropsLocale<'enterprise.media'>['t'] = makeTranslate(dictionaries.zh, commonZh)
const video: VideoAttachmentRef = {
  attachmentId: brandString<AttachmentId>(`sha256:${'c'.repeat(64)}`),
  mediaType: 'video/mp4',
  bytes: 12,
  name: 'generated-video-1.mp4',
}

function settled(overrides: Partial<ToolResultNode> = {}): ToolResultNode {
  const argsRaw = '{"prompt":"A red ball rolls","seconds":2}'
  return {
    kind: 'tool-result',
    seq: 1,
    time: 2,
    callId: 'generated-video-call',
    name: 'generate_video',
    args: PartialArguments.fromText(argsRaw),
    call: { name: 'generate_video', argsRaw },
    callTime: 1,
    content: [{ type: 'file', attachment: video }],
    isError: false,
    meta: {
      model: 'video-model',
      prompt: 'A red ball rolls',
      size: '1280*720',
      seconds: 2,
      taskId: 'video-task',
      videos: [video],
    },
    subCalls: [],
    ...overrides,
  }
}

function rowProps(block: ToolResultNode): Parameters<typeof GeneratedVideoRow>[0] {
  const list = createSnapshotStore<SessionListState>({
    ids: [SID],
    byId: {
      [SID]: {
        id: SID, displayTitle: 'generated', running: false, blank: false, updatedAt: 0, cwd: '/w/app', retainedBy: [],
      },
    } as Record<SessionId, SessionSummary>,
    current: SID,
    phase: 'ready',
    projectionsBySession: {},
    jobsBySession: {},
    currentAddress: undefined,
  } as SessionListState)
  return {
    useDisclosure,
    callId: block.callId,
    toolName: 'generate_video',
    phase: 'result',
    block,
    openFile: vi.fn(),
    renderSlot: vi.fn(),
    loadImage: vi.fn<MessageImageLoader>(async () => 'blob:image'),
    useContextMenu: contextMenuHook(),
    resolveFilePath: (path: string) => path,
    sessionId: SID,
    useAccess: vi.fn(() => true),
    useChat: vi.fn(),
    useConversation: vi.fn(),
    useInput: vi.fn(),
    inputActions: {} as never,
    usePanelInfo: vi.fn(),
    useRemoteAccess: vi.fn(),
    useResource: vi.fn(),
    useSession: vi.fn(() => false),
    useSessions: bindSnapshotSelector(list),
    useSessionAccess: vi.fn(() => true),
    useSessionRetainInfo: vi.fn(),
    useSessionStatus: vi.fn(),
    useProjection: vi.fn(() => undefined),
    useTrajectory: vi.fn(),
    useWorkspaceAccess: vi.fn(),
    useWorkspaces: vi.fn(),
    revealPanel: vi.fn(() => false),
    reviewPanel: vi.fn(() => false),
    SessionProvider: ({ children }: { children?: import('react').ReactNode }) => <>{children}</>,
    t,
    ...responsiveHooks(),
    ...themeHooks(),
  } as Parameters<typeof GeneratedVideoRow>[0]
}

describe('generatedVideoCardModel', () => {
  it('derives request facts and durable videos from a settled generate_video result', () => {
    expect(generatedVideoCardModel(settled())).toEqual({
      model: 'video-model',
      prompt: 'A red ball rolls',
      size: '1280*720',
      seconds: 2,
      videos: [video],
    })
  })

  it('declines malformed video metadata and unrelated calls', () => {
    for (const meta of [
      undefined,
      null,
      {},
      { model: '', prompt: 'x', videos: [video] },
      { model: 'm', prompt: 7, videos: [video] },
      { model: 'm', prompt: 'x', videos: [] },
      { model: 'm', prompt: 'x', size: '', videos: [video] },
      { model: 'm', prompt: 'x', seconds: 1.5, videos: [video] },
      { model: 'm', prompt: 'x', videos: [{ ...video, mediaType: 'image/png' }] },
    ]) expect(generatedVideoCardModel(settled({ meta }))).toBeNull()
    expect(generatedVideoCardModel(settled({ isError: true }))).toBeNull()
    expect(generatedVideoCardModel(settled({ call: { name: 'other', argsRaw: '{}' } }))).toBeNull()
  })

  it('derives the same result without depending on the originating call stage', () => {
    expect(generatedVideoResult([
      { type: 'text', text: 'Generated 1 video.' },
      ...settled().content,
    ], settled().meta)).toMatchObject({
      model: 'video-model',
      videos: [video],
    })
    expect(generatedVideoResult([{ type: 'text', text: 'no video' }], settled().meta)).toBeNull()
  })
})

describe('GeneratedVideoRow', () => {
  it('renders only the Tool execution row', () => {
    const view = render(<GeneratedVideoRow {...rowProps(settled())} />)
    expect(view.container.querySelector('[data-tool="generate_video"]')).not.toBeNull()
    expect(view.container.querySelector('[data-generated-videos]')).toBeNull()
    expect(view.container.querySelector('[data-generated-video]')).toBeNull()
  })

  it('keeps failures on the text fallback without opening a player', () => {
    const view = render(<GeneratedVideoRow {...rowProps(settled({
      isError: true,
      meta: undefined,
      content: [{ type: 'text', text: 'Video generation failed' }],
    }))} />)
    expect(view.container.textContent).toContain('Video generation failed')
  })

  it('registers only the generate_video execution row', () => {
    const registered: { name: unknown; key?: unknown; children?: unknown }[] = []
    const ctx = new Context()
    Object.assign(ctx, {
      slots: {
        inject: (_name: string, callback: () => () => void) => callback(),
        register: (options: { name: unknown; key?: unknown; children?: unknown }) => {
          registered.push(options)
          return () => undefined
        },
      },
    })
    generatedVideoToolview.apply(ctx)
    expect(registered).toEqual([{
      name: 'tool.call.toolview',
      key: 'generate_video',
      locale: 'enterprise.media',
    }])
  })
})
