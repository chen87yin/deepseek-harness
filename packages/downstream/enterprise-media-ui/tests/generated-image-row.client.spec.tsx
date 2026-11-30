// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { AttachmentId, ImageAttachmentRef } from '@deepseek-ai/dsh-attachment/types'
import type { ToolResultNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import { useDisclosure } from '@deepseek-ai/dsh-client-ui-chat/src/client/chat/use-disclosure.ts'
import { bindSnapshotSelector, contextMenuHook, makeTranslate, responsiveHooks, themeHooks } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { PartialArguments } from '@deepseek-ai/dsh-util-values'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { dictionaries } from '../src/client/locale.ts'
import { generatedImageCardModel, generatedImageResult } from '../src/client/tool/models/generated-image-card-model.ts'
import { GeneratedImageRow, generatedImageToolview } from '../src/client/tool/toolviews/generated-image-row.tsx'

afterEach(cleanup)

const SID = 'generated-session' as SessionId
const t: PropsLocale<'enterprise.media'>['t'] = makeTranslate(dictionaries.zh, commonZh)
const image: ImageAttachmentRef = {
  attachmentId: brandString<AttachmentId>('generated-image'),
  mediaType: 'image/png',
  bytes: 68,
  width: 1,
  height: 1,
  name: 'generated-image-1.png',
}

function settled(overrides: Partial<ToolResultNode> = {}): ToolResultNode {
  const argsRaw = '{"prompt":"A red square"}'
  return {
    kind: 'tool-result',
    seq: 1,
    time: 2,
    callId: 'generated-call',
    name: 'generate_image',
    args: PartialArguments.fromText(argsRaw),
    call: { name: 'generate_image', argsRaw },
    callTime: 1,
    content: [
      { type: 'text', text: 'Generated 1 image with image-model.' },
      { type: 'image', attachment: image },
    ],
    isError: false,
    meta: { model: 'image-model', prompt: 'A red square', size: '1024x1024' },
    subCalls: [],
    ...overrides,
  }
}

function rowProps(block: ToolResultNode): Parameters<typeof GeneratedImageRow>[0] {
  const list = createSnapshotStore<SessionListState>({
    ids: [SID],
    byId: {
      [SID]: {
        id: SID, displayTitle: 'generated', running: false, blank: false, updatedAt: 0, cwd: '/w/app', retainedBy: {},
      },
    },
    phase: 'ready',
    projectionsBySession: {},
  })
  return {
    useDisclosure,
    callId: block.callId,
    toolName: block.call?.name ?? 'generate_image',
    phase: 'result',
    block,
    openFile: vi.fn(),
    renderSlot: vi.fn(),
    loadImage: vi.fn(async () => 'blob:generated'),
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
  } as Parameters<typeof GeneratedImageRow>[0]
}

describe('generatedImageCardModel', () => {
  it('derives request facts and durable images from a settled generate_image result', () => {
    expect(generatedImageCardModel(settled())).toEqual({
      model: 'image-model',
      prompt: 'A red square',
      size: '1024x1024',
      images: [{ attachment: image }],
    })
  })

  it('declines malformed metadata, errors, missing images, and unrelated calls', () => {
    for (const meta of [undefined, null, {}, { model: '', prompt: 'x' }, { model: 'm', prompt: 7 }]) {
      expect(generatedImageCardModel(settled({ meta }))).toBeNull()
    }
    expect(generatedImageCardModel(settled({ isError: true }))).toBeNull()
    expect(generatedImageCardModel(settled({ content: [{ type: 'text', text: 'no image' }] }))).toBeNull()
    expect(generatedImageCardModel(settled({ call: { name: 'other', argsRaw: '{}' } }))).toBeNull()
  })

  it('derives the same result without depending on the originating call stage', () => {
    expect(generatedImageResult(settled().content, settled().meta)).toMatchObject({
      model: 'image-model',
      images: [{ attachment: image }],
    })
    expect(generatedImageResult([{ type: 'text', text: 'no image' }], settled().meta)).toBeNull()
  })
})

describe('GeneratedImageRow', () => {
  it('renders only the Tool execution row', () => {
    const view = render(<GeneratedImageRow {...rowProps(settled())} />)
    expect(view.container.querySelector('[data-tool="generate_image"]')).not.toBeNull()
    expect(view.container.querySelector('[data-generated-images]')).toBeNull()
    expect(view.container.querySelector('[data-generated-image]')).toBeNull()
  })

  it('keeps failures on the text fallback without opening a gallery', () => {
    const view = render(<GeneratedImageRow {...rowProps(settled({
      isError: true,
      meta: undefined,
      content: [{ type: 'text', text: 'Image generation failed' }],
    }))} />)
    expect(view.container.textContent).toContain('Image generation failed')
  })

  it('renders image edits with the edit title', () => {
    const view = render(<GeneratedImageRow {...rowProps(settled({
      args: PartialArguments.fromText('{"prompt":"Make it blue","sourcePosition":1}'),
      call: { name: 'generate_image', argsRaw: '{"prompt":"Make it blue","sourcePosition":1}' },
    }))} />)
    expect(view.container.querySelector('[data-tool="generate_image"]')).not.toBeNull()
    expect(view.container.textContent).toContain('编辑图片')
  })

  it('registers only the generate_image execution row', () => {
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
    generatedImageToolview.apply(ctx)
    expect(registered).toEqual([{
      name: 'tool.call.toolview',
      key: 'generate_image',
      locale: 'enterprise.media',
    }])
  })

})
