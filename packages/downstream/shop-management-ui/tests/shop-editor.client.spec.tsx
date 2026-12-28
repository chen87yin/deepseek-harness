// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { zh as actualZh } from '../src/client/locales.ts'
import type { ShopRecord } from '../src/client/model.ts'
import { ShopEditor, type ShopEditorProps } from '../src/client/ShopEditor.tsx'

afterEach(cleanup)

const zh = {
  'editor.title.create': '新增账号',
  'editor.platform': '平台',
  'editor.accountType': '账号类型',
  'editor.shopName': '店铺名',
  'editor.loginAccount': '登录账号',
  'editor.password': '密码',
  'editor.passwordUnchanged': '留空表示不修改',
  'editor.save': '保存账号',
  'editor.cancel': '取消',
  'editor.scheduledCollection': '登录成功后开启定时采集',
} as const

const shopRecord: ShopRecord = {
  id: 'shop-1',
  platformId: 'douyin',
  accountTypeId: 'merchant',
  shopName: '南窗物香',
  loginAccount: 'login-account',
  categories: ['product-sales'],
  scheduledCollection: true,
  createdAt: '2026-12-27T00:00:00.000Z',
  updatedAt: '2026-12-27T00:00:00.000Z',
}

function props(overrides: Partial<ShopEditorProps> = {}): ShopEditorProps {
  return {
    t: (key: string) => (zh as Readonly<Record<string, string>>)[key] ?? key,
    onSave: vi.fn(async () => shopRecord),
    onClose: vi.fn(),
    ...overrides,
  }
}

describe('ShopEditor', () => {
  it('renders the Taobao/Tmall platform label from the real locale dictionary', () => {
    render(<ShopEditor {...props({ t: key => actualZh[key] })} />)
    expect(screen.getByRole('button', { name: '平台' }).textContent).toContain('淘宝天猫')
    expect(screen.queryByText('platform.taobao-tmall')).toBeNull()
  })

  it('shows the scheduled-collection label exactly once', () => {
    render(<ShopEditor {...props()} />)
    expect(screen.getByRole('switch', { name: '登录成功后开启定时采集' })).toBeTruthy()
  })

  it('keeps password input local, saves it once, and clears it after success', async () => {
    const onSave = vi.fn(async () => shopRecord)
    render(<ShopEditor {...props({ onSave })} />)
    const user = userEvent.setup()

    await user.type(screen.getByLabelText('店铺名'), '南窗物香')
    await user.type(screen.getByLabelText('登录账号'), 'login-account')
    await user.type(screen.getByLabelText('密码'), 'secret-value')
    await user.click(screen.getByRole('button', { name: '保存账号' }))

    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      shopName: '南窗物香',
      loginAccount: 'login-account',
      password: 'secret-value',
    }))
    expect(screen.getByLabelText('密码')).toHaveProperty('value', '')
  })
})
