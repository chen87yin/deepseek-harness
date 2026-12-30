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

const report = {
  id: 'report-1',
  name: '周报',
  description: '汇总每周经营数据',
  parameterSchema: {
    type: 'object',
    required: ['date_period'],
    properties: {
      date_period: {
        type: 'object',
        title: '取数周期',
        required: ['from', 'to'],
        properties: {
          from: { type: 'string', format: 'date' },
          to: { type: 'string', format: 'date' },
        },
      },
    },
  },
  sortOrder: 10,
  selected: true,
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
    report,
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
    expect(screen.getByText(en['jobs.jobId'])).toBeTruthy()
    expect(screen.getByText('job-1')).toBeTruthy()
    expect(screen.getByText('南窗物香氛旗舰店')).not.toBeNull()
    expect(screen.getByText('取数周期')).toBeTruthy()
    expect(screen.getByText('2026-12-01 to 2026-12-07')).toBeTruthy()
    expect(screen.getByRole('button', { name: downloadName('report.html') })).toBeTruthy()
    expect(screen.getByRole('button', { name: downloadName('data.md') })).toBeTruthy()
    expect(screen.getByRole('button', { name: downloadName('data.json') })).toBeTruthy()
    expect(screen.getByText('1m 0s')).toBeTruthy()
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
    expect(screen.getByRole('button', { name: downloadName('report.html') })).toBeTruthy()
    expect(screen.getByRole('button', { name: downloadName('data.md') })).toBeTruthy()
    expect(screen.getByRole('button', { name: downloadName('data.json') })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /unsafe\.html/u })).toBeNull()
  })

  it('shows a queued notice instead of an empty artifact list', () => {
    detail({
      job: {
        id: succeeded.id,
        reportId: succeeded.reportId,
        reportName: succeeded.reportName,
        status: 'QUEUED',
        createdAt: succeeded.createdAt,
        parameterValues: succeeded.parameterValues,
        shopIds: succeeded.shopIds,
        artifacts: [],
      },
    })
    expect(screen.getByText(en['jobs.queuedNotice'])).toBeTruthy()
    expect(screen.queryByText(en['jobs.artifacts'])).toBeNull()
  })

  it('reports when a succeeded run has no downloadable artifacts', () => {
    detail({
      job: {
        ...succeeded,
        artifacts: [],
      },
    })
    expect(screen.getByText(en['jobs.noArtifacts'])).toBeTruthy()
    expect(screen.queryByText(en['jobs.artifacts'])).toBeNull()
  })

  it('adds all pending artifacts in order and marks them added', async () => {
    const user = userEvent.setup()
    const onAddToConversation = vi.fn<ComponentProps<typeof JobDetail>['onAddToConversation']>(async () => true)
    detail({ onAddToConversation })

    await user.click(screen.getByRole('button', { name: en['jobs.addAll'] }))

    await vi.waitFor(() => {
      expect(screen.getAllByRole('button', { name: en['artifact.added'] })).toHaveLength(3)
    })
    expect(onAddToConversation.mock.calls.map(call => call[1].fileName))
      .toEqual(['report.html', 'data.md', 'data.json'])
    expect(screen.getByText('3 / 3 added')).toBeTruthy()
    const done = screen.getByRole<HTMLButtonElement>('button', { name: en['jobs.addAllDoneLabel'] })
    expect(done.disabled).toBe(true)
  })

  it('keeps successful artifacts after a partial batch failure and allows retry', async () => {
    const user = userEvent.setup()
    const onAddToConversation = vi.fn<ComponentProps<typeof JobDetail>['onAddToConversation']>()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true)
      .mockResolvedValue(true)
    detail({ onAddToConversation })

    await user.click(screen.getByRole('button', { name: en['jobs.addAll'] }))

    await vi.waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Added 1 of 3 files')
    })
    expect(onAddToConversation).toHaveBeenCalledTimes(2)
    expect(screen.getAllByRole('button', { name: en['artifact.added'] })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: en['artifact.addToChat'] })).toHaveLength(2)
    expect(screen.getByText('1 / 3 added')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: en['jobs.addAll'] }))
    await vi.waitFor(() => {
      expect(screen.getAllByRole('button', { name: en['artifact.added'] })).toHaveLength(3)
    })
    expect(onAddToConversation.mock.calls.map(call => call[1].fileName))
      .toEqual(['report.html', 'data.md', 'data.md', 'data.json'])
  })

  it('only reports that an artifact is already added without adding it again', async () => {
    const user = userEvent.setup()
    const onAddToConversation = vi.fn(async () => true)
    detail({ onAddToConversation })

    const add = screen.getAllByRole('button', { name: en['artifact.addToChat'] })[0]!
    await user.click(add)
    await vi.waitFor(() => {
      expect(screen.getAllByRole('button', { name: en['artifact.added'] })).toHaveLength(1)
    })
    await user.click(screen.getByRole('button', { name: en['artifact.added'] }))

    expect(await screen.findByText(en['artifact.alreadyAdded'])).toBeTruthy()
    expect(onAddToConversation).toHaveBeenCalledTimes(1)
  })
})

function downloadName(fileName: string): string {
  return en['artifact.downloadNamed'].replace('{fileName}', fileName)
}
