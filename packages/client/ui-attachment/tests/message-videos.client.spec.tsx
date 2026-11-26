// @vitest-environment jsdom
import { act, cleanup, fireEvent } from '@testing-library/react'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { AttachmentId, VideoAttachmentRef } from '@deepseek-ai/dsh-attachment'
import { brandString } from '@deepseek-ai/dsh-brand'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { MessageVideoLoader } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { en, zh } from '@deepseek-ai/dsh-client-ui-conversation/src/client/locales.ts'
import * as attachmentPlugin from '../src/client/index.ts'

afterEach(cleanup)

const video: VideoAttachmentRef = {
  attachmentId: brandString<AttachmentId>(`sha256:${'b'.repeat(64)}`),
  mediaType: 'video/mp4',
  name: 'generated-video-1.mp4',
  bytes: 12,
}

async function bench(loadVideo: MessageVideoLoader) {
  const runtime = await SlotTestRuntime.create()
  onTestFinished(() => runtime.dispose())
  runtime.ctx.provide('fileDrag', {
    actions: { prepare: vi.fn(async () => ({ start: () => true, release: () => {} })), reportFailure: vi.fn() },
    read: vi.fn(() => undefined),
  })
  const locale = new LocaleRuntime(runtime.ctx)
  locale.register('conversation', { en, zh })
  locale.setLocale('en')
  runtime.ctx.provide('locale', locale)
  runtime.slots.installLocale(locale)
  await runtime.mount(attachmentPlugin)
  await runtime.sessions.add({ id: 'video-session' })
  const session = runtime.sessions.retainFor(runtime.ctx, brandString<SessionId>('video-session'))
  const owner = { videos: [video], loadVideo, align: 'start' as const }
  await runtime.root.declare({
    'tool.call.generated-videos': { kind: 'single', scope: 'session' },
  }, ({ renderSlot, SessionProvider }) => <SessionProvider session={session}>
    {renderSlot('tool.call.generated-videos', owner)}
  </SessionProvider>)
  return { runtime, view: runtime.renderRoot() }
}

describe('generated video slot', () => {
  it('shows loading, then native playback controls for a durable video', async () => {
    let resolve!: (url: string) => void
    const loadVideo = vi.fn(() => new Promise<string>((done) => { resolve = done }))
    const { view } = await bench(loadVideo)
    expect(view.container.textContent).toContain('Loading video')
    await act(async () => { resolve('blob:video') })
    const element = view.container.querySelector('video')
    expect(element?.getAttribute('src')).toBe('blob:video')
    expect(element?.hasAttribute('controls')).toBe(true)
    expect(element?.getAttribute('aria-label')).toBe('generated-video-1.mp4')
    expect(loadVideo).toHaveBeenCalledWith(video)
  })

  it('shows a retry control after load failure and retries on click', async () => {
    const loadVideo = vi.fn()
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValueOnce('blob:retried')
    const { view } = await bench(loadVideo)
    const retry = await view.findByText('Video failed to load; click to retry')
    fireEvent.click(retry)
    expect((await view.findByLabelText('generated-video-1.mp4')).getAttribute('src')).toBe('blob:retried')
  })
})
