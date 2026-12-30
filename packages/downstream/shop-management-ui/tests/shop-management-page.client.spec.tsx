// @vitest-environment jsdom

import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots/client'
import { ShopManagementPage, type ShopManagementSectionProps } from '../src/client/ShopManagementPage.tsx'
import type { ShopManagementPageState } from '../src/client/model.ts'

afterEach(cleanup)

const globalStandardProps = {} as GlobalStandardProps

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
  'page.collectionFailed': '无法开始采集，请重试。',
  'editor.cancel': '取消',
  'editor.title.create': '新增账号',
  'editor.shopName': '店铺名',
  'editor.loginAccount': '登录账号',
  'editor.password': '密码',
  'editor.save': '保存账号',
  'editor.saveFailed': '保存失败，请重试。',
  'status.logged-in': '已登录',
  'status.login-required': '未登录',
  'status.unavailable': '无法检测',
  'status.loading': '检测中',
  'platform.jd': '京东',
  'accountType.merchant': '商家账号',
  'chrome.installed': '已安装',
  'chrome.missing': '未安装',
  'chrome.version': '版本',
  'chrome.rescan': '重新扫描',
  'schedule.save': '保存计划',
  'schedule.taskTitle': '店铺数据采集',
  'delete.confirm': '删除',
  'delete.failed': '删除失败，请重试。',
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
    ...globalStandardProps,
    usePage: ((selector: (value: ShopManagementPageState) => ShopManagementPageState) => selector(page)) as ShopManagementSectionProps['usePage'],
    t: (key: string) => (zh as Readonly<Record<string, string>>)[key] ?? key,
    close: () => {},
    enter: vi.fn(),
    saveShop: vi.fn(),
    deleteShop: vi.fn(),
    startCollection: vi.fn(async () => {}),
    saveSchedule: vi.fn(),
    rescanChrome: vi.fn(),
    ...overrides,
  }
}

describe('ShopManagementPage', () => {
  it('shows unavailable login state without offering a login control', () => {
    render(<ShopManagementPage {...props(state())} />)
    expect(screen.getByText('无法检测')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '登录' })).toBeNull()
  })

  it('starts immediate collection with shop identifiers and no password', async () => {
    const startCollection = vi.fn(async () => {})
    render(<ShopManagementPage {...props(state(), { startCollection })} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: '立即采集' }))
    expect(startCollection).toHaveBeenCalledWith('shop-1')
    expect(JSON.stringify(startCollection.mock.calls)).not.toContain('saved-password')
  })

  it('searches localized platform and account-type labels', async () => {
    render(<ShopManagementPage {...props(state())} />)
    await userEvent.setup().type(screen.getByLabelText('搜索店铺'), '京东')
    expect(screen.getByText('测试店铺')).toBeTruthy()
  })

  it('keeps the delete dialog open and reports localized failure', async () => {
    const deleteShop = vi.fn(async () => { throw new Error('delete failed') })
    render(<ShopManagementPage {...props(state(), { deleteShop })} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: '删除' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '删除' }))
    expect(await screen.findByText('删除失败，请重试。')).toBeTruthy()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('supplies a locale-owned title when creating the first schedule', async () => {
    const saveSchedule = vi.fn(async () => ({ enabled: true, title: '店铺数据采集', time: '09:00', timeZone: 'Asia/Shanghai' }))
    render(<ShopManagementPage {...props(state({ schedule: null }), { saveSchedule })} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: '调整采集任务' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '保存计划' }))
    expect(saveSchedule).toHaveBeenCalledWith(expect.objectContaining({ title: '店铺数据采集' }))
  })

  it('reports immediate-collection failure without an unhandled rejection', async () => {
    const startCollection = vi.fn(async () => { throw new Error('collect failed') })
    render(<ShopManagementPage {...props(state(), { startCollection })} />)
    await userEvent.setup().click(screen.getByRole('button', { name: '立即采集' }))
    expect(await screen.findByText('无法开始采集，请重试。')).toBeTruthy()
  })

  it('returns to the shop list after saving a new account', async () => {
    const saveShop = vi.fn(async () => ({
      ...state().shops[0]!,
      id: 'shop-2',
      shopName: '南窗物香',
      loginAccount: 'login-account',
    }))
    render(<ShopManagementPage {...props(state(), { saveShop })} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: '新增账号' }))
    await user.type(screen.getByLabelText('店铺名'), '南窗物香')
    await user.type(screen.getByLabelText('登录账号'), 'login-account')
    await user.type(screen.getByLabelText('密码'), 'secret-value')
    await user.click(screen.getByRole('button', { name: '保存账号' }))

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: '新增账号' })).toBeNull()
    })
    expect(screen.getByRole('button', { name: '新增账号' })).toBeTruthy()
    expect(screen.getByText('测试店铺')).toBeTruthy()
    expect(saveShop).toHaveBeenCalledWith(expect.objectContaining({
      shopName: '南窗物香',
      loginAccount: 'login-account',
      password: 'secret-value',
    }))
  })

  it('keeps the editor open and reports failure when saving a new account fails', async () => {
    const saveShop = vi.fn(async () => { throw new Error('save failed') })
    render(<ShopManagementPage {...props(state(), { saveShop })} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: '新增账号' }))
    await user.type(screen.getByLabelText('店铺名'), '南窗物香')
    await user.type(screen.getByLabelText('登录账号'), 'login-account')
    await user.type(screen.getByLabelText('密码'), 'secret-value')
    await user.click(screen.getByRole('button', { name: '保存账号' }))

    expect(await screen.findByText('保存失败，请重试。')).toBeTruthy()
    expect(screen.getByRole('heading', { name: '新增账号' })).toBeTruthy()
  })

  it('does not re-enter when the projection supplies a new enter function', () => {
    const firstEnter = vi.fn(async () => {})
    const secondEnter = vi.fn(async () => {})
    const { rerender } = render(<ShopManagementPage {...props(state({ status: 'loading' }), { enter: firstEnter })} />)
    rerender(<ShopManagementPage {...props(state({ status: 'loading' }), { enter: secondEnter })} />)
    expect(secondEnter).not.toHaveBeenCalled()
  })
})
