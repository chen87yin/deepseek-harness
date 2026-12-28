import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import {
  ACCOUNT_TYPE_MERCHANT,
  CATEGORY_PRODUCT_SALES,
  PLATFORM_DOUYIN,
} from '../src/catalog.ts'
import { ShopManagementError, ShopManagementService, type ShopSaveRequest } from '../src/service.ts'
import type { ShopStore } from '../src/store.ts'
import type { StoredShopDocument } from '../src/types.ts'

function request(): ShopSaveRequest {
  return {
    platformId: PLATFORM_DOUYIN,
    accountTypeId: ACCOUNT_TYPE_MERCHANT,
    shopName: '测试店铺',
    loginAccount: 'account-1',
    password: 'saved-password',
    categories: [CATEGORY_PRODUCT_SALES],
    scheduledCollection: true,
  }
}

function storeWith(initial: StoredShopDocument = { version: 1, shops: [], schedule: null }): ShopStore {
  let state = initial
  return {
    load: async () => state,
    save: async (next) => { state = next },
  }
}

function serviceWith(
  store: ShopStore,
  inspector?: { readonly inspect: ReturnType<typeof vi.fn> },
): ShopManagementService {
  const ctx = new Context()
  if (inspector !== undefined) ctx.provide('shopLoginInspector', inspector as never)
  return new ShopManagementService(ctx, { loginSkillName: 'platform-login' }, store)
}

describe('login status inspection', () => {
  it('inspects each shop once and reports unavailable when no inspector exists', async () => {
    const service = serviceWith(storeWith())
    const shop = await service.saveShop(request())
    await expect(service.inspectLoginStatuses()).resolves.toEqual({ [shop.id]: 'unavailable' })
  })

  it('does not write transient inspection results to the stored database record', async () => {
    const inspector = { inspect: vi.fn(async () => 'login-required' as const) }
    const service = serviceWith(storeWith(), inspector)
    const shop = await service.saveShop(request())
    await expect(service.inspectLoginStatuses()).resolves.toEqual({ [shop.id]: 'login-required' })
    expect((await service.getState()).shops).toContainEqual(shop)
    expect(inspector.inspect).toHaveBeenCalledOnce()
  })

  it('rejects a disabled shop when building an immediate collection prompt', async () => {
    const service = serviceWith(storeWith())
    const shop = await service.saveShop({ ...request(), scheduledCollection: false })
    await expect(service.resolveCollectionPrompt([shop.id])).rejects.toBeInstanceOf(ShopManagementError)
  })

  it('uses stable non-localized codes for empty and disabled prompt selections', async () => {
    const service = serviceWith(storeWith())
    await expect(service.resolveCollectionPrompt([]))
      .rejects.toMatchObject({ message: 'SHOP_MANAGEMENT_NO_SHOPS_SELECTED' })
    const shop = await service.saveShop({ ...request(), scheduledCollection: false })
    await expect(service.resolveCollectionPrompt([shop.id]))
      .rejects.toMatchObject({ message: 'SHOP_MANAGEMENT_SHOP_NOT_FOUND_OR_DISABLED' })
  })
})
