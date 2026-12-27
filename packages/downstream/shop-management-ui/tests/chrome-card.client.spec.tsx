// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChromeCard, type ChromeCardProps } from '../src/client/ChromeCard.tsx'

afterEach(cleanup)

const zh = {
  'chrome.title': '用户浏览器',
  'chrome.name': 'Google Chrome',
  'chrome.installed': '已安装',
  'chrome.missing': '未安装',
  'chrome.version': '版本',
  'chrome.rescan': '重新扫描',
} as const

function props(overrides: Partial<ChromeCardProps> = {}): ChromeCardProps {
  return {
    t: (key: string) => (zh as Readonly<Record<string, string>>)[key] ?? key,
    chrome: { installed: true, version: '139.0.7258.67' },
    onRescan: vi.fn(),
    ...overrides,
  }
}

describe('ChromeCard', () => {
  it('shows the installed Google Chrome version and rescans on demand', async () => {
    const onRescan = vi.fn()
    render(<ChromeCard {...props({ onRescan })} />)
    expect(screen.getByText('Google Chrome')).toBeTruthy()
    expect(screen.getByText('139.0.7258.67')).toBeTruthy()
    await userEvent.setup().click(screen.getByRole('button', { name: '重新扫描' }))
    expect(onRescan).toHaveBeenCalledOnce()
  })

  it('shows missing state without a version', () => {
    render(<ChromeCard {...props({ chrome: { installed: false } })} />)
    expect(screen.getByText('未安装')).toBeTruthy()
    expect(screen.queryByText(/139\.0\./)).toBeNull()
  })
})
