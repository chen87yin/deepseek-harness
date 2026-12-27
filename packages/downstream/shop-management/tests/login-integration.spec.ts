import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import {
  ACCOUNT_TYPE_MERCHANT,
  CATEGORY_PRODUCT_SALES,
  PLATFORM_DOUYIN,
} from '../src/catalog.ts'
import { createShopStore, type ShopStore } from '../src/store.ts'
import { ShopManagementError, ShopManagementService, type ShopSaveRequest } from '../src/service.ts'

interface CredentialHarness {
  readonly readRecord: ReturnType<typeof vi.fn>
  readonly modifyRecord: ReturnType<typeof vi.fn>
  readonly deleteRecord: ReturnType<typeof vi.fn>
  readonly listRecords: ReturnType<typeof vi.fn>
}

function credentialHarness(): CredentialHarness {
  const records = new Map<string, unknown>()
  return {
    readRecord: vi.fn(async (key: string) => records.get(key)),
    modifyRecord: vi.fn(async (key: string, mutate: (current: unknown) => Promise<unknown>) => {
      const next = await mutate(records.get(key))
      if (next !== undefined) records.set(key, next)
      return next
    }),
    deleteRecord: vi.fn(async (key: string) => {
      records.delete(key)
    }),
    listRecords: vi.fn(async () => [...records.keys()].map(key => ({ key }))),
  }
}

function serviceWithStore(
  store: ShopStore,
  credentials: CredentialHarness,
  inspector?: { readonly inspect: ReturnType<typeof vi.fn> },
): ShopManagementService {
  const ctx = new Context()
  ctx.provide('credentials', credentials as never)
  if (inspector !== undefined) ctx.provide('shopLoginInspector', inspector as never)
  return new ShopManagementService(ctx, { storeFile: join(tmpdir(), 'shops.json'), loginSkillName: 'platform-login' }, store)
}

function temporaryStore(): { readonly store: ShopStore; dispose(): void } {
  const root = mkdtempSync(join(tmpdir(), 'shop-management-'))
  return { store: createShopStore(join(root, 'shops.json')), dispose: () => { rmSync(root, { recursive: true, force: true }) } }
}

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

describe('login status inspection', () => {
  it('inspects each shop once and reports unavailable when no inspector exists', async () => {
    const storage = temporaryStore()
    const service = serviceWithStore(storage.store, credentialHarness())
    try {
      const shop = await service.saveShop(request())
      await expect(service.inspectLoginStatuses()).resolves.toEqual({ [shop.id]: 'unavailable' })
    } finally {
      storage.dispose()
    }
  })

  it('returns only inspection results without writing them to the shop document', async () => {
    const storage = temporaryStore()
    const inspector = {
      inspect: vi.fn(async (input: { readonly shopId: string }) =>
        input.shopId === 'expected' ? 'logged-in' : 'login-required'),
    }
    const service = serviceWithStore(storage.store, credentialHarness(), inspector)
    try {
      const shop = await service.saveShop(request())
      await expect(service.inspectLoginStatuses()).resolves.toEqual({ [shop.id]: 'login-required' })
      expect((await service.getState()).shops).toContainEqual(shop)
      expect(inspector.inspect).toHaveBeenCalledOnce()
    } finally {
      storage.dispose()
    }
  })

  it('rejects an immediate collection prompt that includes a disabled shop', async () => {
    const storage = temporaryStore()
    const service = serviceWithStore(storage.store, credentialHarness())
    try {
      const shop = await service.saveShop({ ...request(), scheduledCollection: false })
      await expect(service.resolveCollectionPrompt([shop.id])).rejects.toBeInstanceOf(ShopManagementError)
    } finally {
      storage.dispose()
    }
  })

  it('rejects an empty immediate collection prompt with a stable non-localized code', async () => {
    const storage = temporaryStore()
    const service = serviceWithStore(storage.store, credentialHarness())
    try {
      await expect(service.resolveCollectionPrompt([]))
        .rejects.toMatchObject({ message: 'SHOP_MANAGEMENT_NO_SHOPS_SELECTED' })
    } finally {
      storage.dispose()
    }
  })

  it('reports a disabled shop selection with a stable non-localized code', async () => {
    const storage = temporaryStore()
    const service = serviceWithStore(storage.store, credentialHarness())
    try {
      const shop = await service.saveShop({ ...request(), scheduledCollection: false })
      await expect(service.resolveCollectionPrompt([shop.id]))
        .rejects.toMatchObject({ message: 'SHOP_MANAGEMENT_SHOP_NOT_FOUND_OR_DISABLED' })
    } finally {
      storage.dispose()
    }
  })
})
