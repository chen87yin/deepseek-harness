// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { JobDetail } from '../src/client/JobDetail.tsx'
import { en } from '../src/client/locales.ts'

const shops = [{
  id: 'shop-1',
  name: '南窗物香氛旗舰店',
  status: 'ENABLED',
  platforms: ['TAOBAO'],
}] as const

const succeeded = {
  id: 'job-1',
  reportId: 'report-1',
  reportName: '周报',
  status: 'SUCCEEDED',
  createdAt: '2026-12-09T10:00:00Z',
  finishedAt: '2026-12-09T10:01:00Z',
  parameterValues: { date_period: { from: '2026-12-01', to: '2026-12-07' } },
  shopIds: ['shop-1'],
  artifacts: [
    { type: 'HTML', fileName: 'report.html', contentType: 'text/html', sizeBytes: 1024, downloadUrl: 'https://files.example/report.html' },
    { type: 'MARKDOWN', fileName: 'data.md', contentType: 'text/markdown', sizeBytes: 512, downloadUrl: 'https://files.example/data.md' },
    { type: 'JSON', fileName: 'data.json', contentType: 'application/json', sizeBytes: 256, downloadUrl: 'https://files.example/data.json' },
  ],
} as const

afterEach(cleanup)
beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(any-hover: hover)',
    addEventListener() {},
    removeEventListener() {},
  }))
})

function detail(overrides: Partial<ComponentProps<typeof JobDetail>> = {}) {
  const props: ComponentProps<typeof JobDetail> = {
    job: succeeded,
    shops,
    t: key => en[key],
    loading: false,
    onClose: vi.fn(),
    onRetry: vi.fn(),
    onDownload: vi.fn(),
    onAddToConversation: vi.fn(async () => true),
    ...overrides,
  }
  return { props, ...render(<JobDetail {...props} />) }
}

describe('report job detail', () => {
  it('renders frozen shops, parameters, and three artifacts', () => {
    detail()
    expect(screen.getByText('南窗物香氛旗舰店')).not.toBeNull()
    expect(screen.getByText((_content, element) =>
      element?.textContent === 'date_period: 2026-12-01 to 2026-12-07')).not.toBeNull()
    expect(screen.getAllByRole('button', { name: en['artifact.download'] })).toHaveLength(3)
    expect(screen.getByText(en['status.succeeded'])).not.toBeNull()
    expect(screen.queryByText('SUCCEEDED')).toBeNull()
  })

  it('formats run timestamps instead of showing serialized timestamps', () => {
    detail()
    const format = new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })

    expect(screen.getByText(format.format(new Date(succeeded.createdAt)))).not.toBeNull()
    expect(screen.getByText(format.format(new Date(succeeded.finishedAt)))).not.toBeNull()
    expect(screen.queryByText(succeeded.createdAt)).toBeNull()
    expect(screen.queryByText(succeeded.finishedAt)).toBeNull()
  })

  it('adds an artifact to the current conversation', async () => {
    const user = userEvent.setup()
    const onAddToConversation = vi.fn(async () => true)
    detail({ onAddToConversation })

    const add = screen.getAllByRole('button', { name: en['artifact.addToChat'] })
    expect(add).toHaveLength(3)
    await user.click(add[0]!)
    expect(onAddToConversation).toHaveBeenCalledWith('job-1', succeeded.artifacts[0])
  })

  it('reports a failed add-to-conversation action', async () => {
    const user = userEvent.setup()
    detail({ onAddToConversation: vi.fn(async () => false) })

    await user.click(screen.getAllByRole('button', { name: en['artifact.addToChat'] })[0]!)
    expect(screen.getByRole('alert').textContent).toContain(en['artifact.addFailed'])
  })

  it('reports a rejected add-to-conversation action', async () => {
    const user = userEvent.setup()
    detail({ onAddToConversation: vi.fn(async () => { throw new Error('unavailable') }) })

    await user.click(screen.getAllByRole('button', { name: en['artifact.addToChat'] })[0]!)
    expect(await screen.findByRole('alert')).toBeDefined()
    expect(screen.getByRole('alert').textContent).toContain(en['artifact.addFailed'])
  })

  it('disables add-to-conversation while the request is pending', async () => {
    const user = userEvent.setup()
    let settle: ((added: boolean) => void) | undefined
    const onAddToConversation = vi.fn(() => new Promise<boolean>((resolve) => { settle = resolve }))
    detail({ onAddToConversation })

    const buttons = screen.getAllByRole('button', { name: en['artifact.addToChat'] })
    await user.click(buttons[0]!)
    expect(screen.getAllByRole('button', { name: en['artifact.addToChat'] })
      .every(button => button.hasAttribute('disabled'))).toBe(true)
    settle?.(true)
    await vi.waitFor(() => {
      expect(screen.getAllByRole('button', { name: en['artifact.addToChat'] })
        .every(button => button.hasAttribute('disabled'))).toBe(false)
    })
  })

  it('shows a failed run and offers retry', async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    detail({
      job: {
        ...succeeded,
        status: 'FAILED',
        errorCode: 'RPA_TIMEOUT',
        errorMessage: '店铺数据源响应超时',
        artifacts: [],
      },
      onRetry,
    })
    expect(screen.getByRole('alert').textContent).toContain('店铺数据源响应超时')
    await user.click(screen.getByRole('button', { name: en['jobs.retry'] }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('filters unsafe artifact URLs before rendering', () => {
    detail({
      job: {
        ...succeeded,
        artifacts: [
          ...succeeded.artifacts,
          {
            type: 'HTML',
            fileName: 'unsafe.html',
            contentType: 'text/html',
            sizeBytes: 1,
            downloadUrl: 'javascript:alert(1)',
          },
        ],
      },
    })
    expect(screen.getAllByRole('button', { name: en['artifact.download'] })).toHaveLength(3)
  })
})
