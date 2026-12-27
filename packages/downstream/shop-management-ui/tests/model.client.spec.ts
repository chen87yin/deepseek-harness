import { describe, expect, it, vi } from 'vitest'
import { createShopManagementModel, type ChromeDetectionResult, type ShopManagementRemote } from '../src/client/model.ts'

function remote(): {
  readonly api: ShopManagementRemote
  readonly getState: ReturnType<typeof vi.fn>
  readonly inspectLoginStatuses: ReturnType<typeof vi.fn>
  readonly getChrome: ReturnType<typeof vi.fn>
} {
  const state = { shops: [], schedule: null }
  const getState = vi.fn(async () => ({ ok: true as const, value: state }))
  const inspectLoginStatuses = vi.fn(async () => ({ ok: true as const, value: {} }))
  const getChrome = vi.fn(async () => ({ ok: true as const, value: { installed: false } as ChromeDetectionResult }))
  return {
    api: {
      getState,
      saveShop: vi.fn(),
      deleteShop: vi.fn(),
      inspectLoginStatuses,
      resolveCollectionPrompt: vi.fn(),
      saveCollectionSchedule: vi.fn(),
      getChrome,
    },
    getState,
    inspectLoginStatuses,
    getChrome,
  }
}

describe('shop management page model', () => {
  it('loads shops, inspects login statuses once, and detects Chrome once on page entry', async () => {
    const { api, getState, inspectLoginStatuses, getChrome } = remote()
    const model = createShopManagementModel(api)

    await model.enter()

    expect(getState).toHaveBeenCalledOnce()
    expect(inspectLoginStatuses).toHaveBeenCalledOnce()
    expect(getChrome).toHaveBeenCalledOnce()
    expect(model.store.getSnapshot()).toMatchObject({
      shops: [],
      schedule: null,
      loginStatuses: {},
      chrome: { installed: false },
      status: 'ready',
    })
  })

  it('resets transient login statuses on every page entry', async () => {
    const { api, inspectLoginStatuses } = remote()
    inspectLoginStatuses.mockResolvedValue({ ok: true as const, value: { 'shop-1': 'logged-in' } })
    const model = createShopManagementModel(api)

    await model.enter()
    expect(model.store.getSnapshot().loginStatuses).toEqual({ 'shop-1': 'logged-in' })

    inspectLoginStatuses.mockResolvedValue({ ok: true as const, value: { 'shop-1': 'login-required' } })
    await model.enter()

    expect(inspectLoginStatuses).toHaveBeenCalledTimes(2)
    expect(model.store.getSnapshot().loginStatuses).toEqual({ 'shop-1': 'login-required' })
  })

  it('stores a stable load failure without exposing the Remote rejection text', async () => {
    const { api, getState } = remote()
    getState.mockRejectedValueOnce(new Error('host-internal-secret-detail'))
    const model = createShopManagementModel(api)

    await model.enter()

    expect(model.store.getSnapshot()).toMatchObject({
      status: 'error',
      error: 'load-failed',
    })
    expect(JSON.stringify(model.store.getSnapshot())).not.toContain('host-internal-secret-detail')
  })
})
