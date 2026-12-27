import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { credentialKey } from '@deepseek-ai/dsh-credentials'
import { describe, expect, it, vi, type Mock } from 'vitest'
import {
  ACCOUNT_TYPE_MERCHANT,
  CATEGORY_PRODUCT_SALES,
  PLATFORM_DOUYIN,
} from '../src/catalog.ts'
import { createShopStore, type ShopStore } from '../src/store.ts'
import { ShopManagementError, ShopManagementService, type ShopSaveRequest } from '../src/service.ts'
import type { ShopId, ShopPlatformId } from '../src/types.ts'

interface CredentialHarness {
  readonly readRecord: Mock<(key: string) => Promise<unknown>>
  readonly modifyRecord: Mock<(key: string, mutate: (current: unknown) => Promise<unknown>) => Promise<unknown>>
  readonly deleteRecord: Mock<(key: string) => Promise<void>>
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
  }
}

function serviceWithStore(store: ShopStore, credentials: CredentialHarness): ShopManagementService {
  const ctx = new Context()
  ctx.provide('credentials', credentials as never)
  return new ShopManagementService(ctx, { storeFile: join(tmpdir(), 'shops.json'), loginSkillName: 'platform-login' }, store)
}

function request(password: string): ShopSaveRequest {
  return {
    platformId: PLATFORM_DOUYIN,
    accountTypeId: ACCOUNT_TYPE_MERCHANT,
    shopName: '测试店铺',
    loginAccount: 'account-1',
    password,
    categories: [CATEGORY_PRODUCT_SALES],
    scheduledCollection: true,
  }
}

function temporaryStore(): { readonly store: ShopStore; readonly file: string; dispose(): void } {
  const root = mkdtempSync(join(tmpdir(), 'shop-management-'))
  const file = join(root, 'shops.json')
  return { store: createShopStore(file), file, dispose: () => { rmSync(root, { recursive: true, force: true }) } }
}

describe('ShopManagementService', () => {
  it('saves, replaces, and deletes a password without returning it from Client methods', async () => {
    const storage = temporaryStore()
    const credentials = credentialHarness()
    const service = serviceWithStore(storage.store, credentials)
    try {
      const created = await service.saveShop(request('first'))
      expect(JSON.stringify(await service.getState())).not.toContain('first')

      await service.saveShop({ ...created, password: 'second' })
      await expect(service.resolveLoginAccount(created.id)).resolves.toMatchObject({ password: 'second' })

      await service.deleteShop(created.id)
      await expect(credentials.readRecord(credentialKey('shop-management', created.id))).resolves.toBeUndefined()
    } finally {
      storage.dispose()
    }
  })

  it('keeps the existing password when an edit omits password', async () => {
    const storage = temporaryStore()
    const credentials = credentialHarness()
    const service = serviceWithStore(storage.store, credentials)
    try {
      const shop = await service.saveShop(request('saved'))
      await service.saveShop({ ...request('saved'), id: shop.id, shopName: '改名店铺' })
      await expect(service.resolveLoginAccount(shop.id)).resolves.toMatchObject({ password: 'saved' })
    } finally {
      storage.dispose()
    }
  })

  it('keeps a created shop ID retryable when the durable write fails after the credential write', async () => {
    const storage = temporaryStore()
    const credentials = credentialHarness()
    let fail = true
    const store: ShopStore = {
      load: async () => storage.store.load(),
      save: async (document) => {
        if (fail) {
          fail = false
          throw new Error('write failed')
        }
        await storage.store.save(document)
      },
    }
    const service = serviceWithStore(store, credentials)
    try {
      let shopId: ShopId | undefined
      try {
        await service.saveShop(request('retry-password'))
      } catch (error) {
        expect(error).toBeInstanceOf(ShopManagementError)
        shopId = (error as ShopManagementError).shopId
      }
      expect(shopId).toBeTypeOf('string')
      await service.saveShop({ ...request('retry-password'), ...shopId === undefined ? {} : { id: shopId } })
      await expect(service.resolveLoginAccount(shopId as ShopId)).resolves.toMatchObject({ password: 'retry-password' })
    } finally {
      storage.dispose()
    }
  })

  it('does not write a password when a create request has invalid non-secret fields', async () => {
    const storage = temporaryStore()
    const credentials = credentialHarness()
    const service = serviceWithStore(storage.store, credentials)
    try {
      await expect(service.saveShop({
        ...request('never-written'),
        platformId: 'invalid' as ShopPlatformId,
      })).rejects.toBeInstanceOf(ShopManagementError)
      expect(credentials.modifyRecord).not.toHaveBeenCalled()
    } finally {
      storage.dispose()
    }
  })

  it('keeps a shop visible when its durable removal write fails before credential deletion', async () => {
    const storage = temporaryStore()
    const credentials = credentialHarness()
    const service = serviceWithStore(storage.store, credentials)
    try {
      const created = await service.saveShop(request('delete-password'))
      let fail = true
      const failingStore: ShopStore = {
        load: async () => storage.store.load(),
        save: async (document) => {
          if (fail) {
            fail = false
            throw new Error('delete write failed')
          }
          await storage.store.save(document)
        },
      }
      const retryService = serviceWithStore(failingStore, credentials)

      await expect(retryService.deleteShop(created.id)).rejects.toThrow('delete write failed')
      expect((await retryService.getState()).shops).toContainEqual(created)
      await expect(credentials.readRecord(credentialKey('shop-management', created.id))).resolves.toBeDefined()

      await retryService.deleteShop(created.id)
      expect((await retryService.getState()).shops).not.toContainEqual(created)
      await expect(credentials.readRecord(credentialKey('shop-management', created.id))).resolves.toBeUndefined()
    } finally {
      storage.dispose()
    }
  })
})
