// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ShopManagementPage, type ShopManagementSectionProps } from '../src/client/ShopManagementPage.tsx'
import type { ShopManagementPageState } from '../src/client/model.ts'

afterEach(cleanup)

const zh = {
  'page.addAccount': '新增账号',
  'page.search': '搜索店铺',
  'page.shopName': '店铺名',
  'page.scheduledCollection': '定时采集',
  'page.loginStatus': '登录状态',
  'page.actions': '操作',
  'page.immediateCollection': '立即采集',
  'page.login': '登录',
  'page.edit': '编辑',
  'page.delete': '删除',
  'page.adjustSchedule': '调整采集任务',
  'page.saveSettings': '保存店铺设置',
  'page.allChangesSaved': '所有修改已保存',
  'page.unsavedChanges': '有未保存修改',
  'status.logged-in': '已登录',
  'status.login-required': '未登录',
  'status.unavailable': '无法检测',
  'status.loading': '检测中',
  'chrome.installed': '已安装',
  'chrome.missing': '未安装',
  'chrome.version': '版本',
  'chrome.rescan': '重新扫描',
} as const

function state(overrides: Partial<ShopManagementPageState> = {}): ShopManagementPageState {
  return {
    shops: [{
      id: 'shop-1',
      platformId: 'jd',
      accountTypeId: 'merchant',
      shopName: '测试店铺',
      loginAccount: 'account',
      categories: ['trade-customer'],
      scheduledCollection: true,
      createdAt: '2026-12-27T00:00:00.000Z',
      updatedAt: '2026-12-27T00:00:00.000Z',
    }],
    schedule: { enabled: true, title: '店铺数据采集', time: '09:00', timeZone: 'Asia/Shanghai' },
    loginStatuses: { 'shop-1': 'unavailable' },
    chrome: { installed: false },
    status: 'ready',
    ...overrides,
  }
}

function props(page: ShopManagementPageState, overrides: Partial<ShopManagementSectionProps> = {}): ShopManagementSectionProps {
  return {
    usePage: ((selector: (value: ShopManagementPageState) => ShopManagementPageState) => selector(page)) as ShopManagementSectionProps['usePage'],
    t: (key: string) => (zh as Readonly<Record<string, string>>)[key] ?? key,
    close: () => {},
    enter: vi.fn(),
    saveShop: vi.fn(),
    deleteShop: vi.fn(),
    startCollection: vi.fn(),
    loginShop: vi.fn(),
    saveSchedule: vi.fn(),
    rescanChrome: vi.fn(),
    ...overrides,
  }
}

describe('ShopManagementPage', () => {
  it('shows unavailable login state without starting login', async () => {
    const loginShop = vi.fn()
    render(<ShopManagementPage {...props(state(), { loginShop })} />)
    expect(screen.getByText('无法检测')).toBeTruthy()
    expect(loginShop).not.toHaveBeenCalled()
  })

  it('starts immediate collection with shop identifiers and no password', async () => {
    const startCollection = vi.fn()
    render(<ShopManagementPage {...props(state(), { startCollection })} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: '立即采集' }))
    expect(startCollection).toHaveBeenCalledWith('shop-1')
    expect(JSON.stringify(startCollection.mock.calls)).not.toContain('saved-password')
  })
})
