import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import {
  ACCOUNT_TYPE_MERCHANT,
  CATEGORY_PRODUCT_SALES,
  PLATFORM_DOUYIN,
} from '../src/catalog.ts'
import { buildCollectionPrompt } from '../src/schedule.ts'
import type { CollectionScheduleBackend } from '../src/schedule.ts'
import { ShopManagementError, ShopManagementService, type ShopSaveRequest } from '../src/service.ts'
import type { ShopStore } from '../src/store.ts'
import type { ShopId, StoredShopDocument } from '../src/types.ts'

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

function storedRequest(password: string): ShopSaveRequest {
  return request(password)
}

function emptyStore(initial: StoredShopDocument = { version: 1, shops: [], schedule: null }): {
  readonly store: ShopStore
  state(): StoredShopDocument
} {
  let state = initial
  return {
    store: {
      load: async () => state,
      save: async (document) => { state = document },
    },
    state: () => state,
  }
}

function serviceWithStore(store: ShopStore): ShopManagementService {
  return new ShopManagementService(
    new Context(),
    { loginSkillName: 'platform-login' },
    store,
  )
}

function scheduleHarness(): {
  readonly backend: CollectionScheduleBackend
  readonly create: ReturnType<typeof vi.fn>
  readonly edit: ReturnType<typeof vi.fn>
} {
  const tasks = new Map<string, { readonly id: string; readonly prompt: string }>()
  const create = vi.fn(async (input: { readonly prompt: string }) => {
    const id = `schedule-${tasks.size + 1}`
    tasks.set(id, { id, prompt: input.prompt })
    return { id }
  })
  const edit = vi.fn(async (input: { readonly id: string; readonly action: string; readonly patch?: { readonly prompt?: string } }) => {
    if (input.action === 'delete') {
      tasks.delete(input.id)
      return { id: input.id, deleted: true }
    }
    const task = tasks.get(input.id)
    if (task === undefined) throw new Error('not found')
    tasks.set(input.id, { ...task, prompt: input.patch?.prompt ?? task.prompt })
    return { id: input.id }
  })
  return {
    create,
    edit,
    backend: { create, edit, list: async () => [...tasks.values()] },
  }
}

function serviceWithSchedule(
  store: ShopStore,
  schedule: CollectionScheduleBackend,
): ShopManagementService {
  const ctx = new Context()
  ctx.provide('schedule', schedule as never)
  return new ShopManagementService(ctx, { loginSkillName: 'platform-login' }, store)
}

describe('ShopManagementService', () => {
  it('persists passwords in the stored record and omits them from Client state', async () => {
    const storage = emptyStore()
    const service = serviceWithStore(storage.store)
    const created = await service.saveShop(storedRequest('first'))
    expect(JSON.stringify(await service.getState())).not.toContain('first')
    await expect(service.resolveLoginAccount(created.id)).resolves.toMatchObject({ password: 'first' })

    await service.saveShop({ ...created, password: 'second' })
    await expect(service.resolveLoginAccount(created.id)).resolves.toMatchObject({ password: 'second' })

    await service.deleteShop(created.id)
    await expect(service.resolveLoginAccount(created.id)).resolves.toBeUndefined()
    expect((await service.getState()).shops).toEqual([])
  })

  it('keeps the existing password when an edit omits password', async () => {
    const storage = emptyStore()
    const service = serviceWithStore(storage.store)
    const shop = await service.saveShop(storedRequest('saved'))
    await service.saveShop({ ...storedRequest('saved'), id: shop.id, shopName: '改名店铺' })
    await expect(service.resolveLoginAccount(shop.id)).resolves.toMatchObject({ password: 'saved' })
  })

  it('requires a password when creating a new shop', async () => {
    const storage = emptyStore()
    const service = serviceWithStore(storage.store)
    const { password: _password, ...withoutPassword } = storedRequest('ignored')
    await expect(service.saveShop(withoutPassword)).rejects.toBeInstanceOf(ShopManagementError)
    expect((await service.getState()).shops).toEqual([])
  })

  it('keeps the previous database record when a durable write fails', async () => {
    const storage = emptyStore()
    let fail = true
    const store: ShopStore = {
      load: () => storage.store.load(),
      save: async (document) => {
        if (fail) {
          fail = false
          throw new Error('write failed')
        }
        await storage.store.save(document)
      },
    }
    const service = serviceWithStore(store)
    await expect(service.saveShop(storedRequest('retry-password'))).rejects.toBeInstanceOf(ShopManagementError)
    expect((await service.getState()).shops).toEqual([])
    await expect(service.saveShop(storedRequest('retry-password'))).resolves.toBeDefined()
    expect((await service.getState()).shops).toHaveLength(1)
  })

  it('serializes concurrent saves so both survive in the database record', async () => {
    const storage = emptyStore()
    const service = serviceWithStore(storage.store)
    await Promise.all([
      service.saveShop(storedRequest('first-concurrent')),
      service.saveShop(storedRequest('second-concurrent')),
    ])
    expect((await service.getState()).shops).toHaveLength(2)
  })

  it('serializes mixed shop and schedule writes without losing either', async () => {
    const storage = emptyStore()
    const schedule = scheduleHarness()
    const service = serviceWithSchedule(storage.store, schedule.backend)
    await Promise.all([
      service.saveShop(storedRequest('mixed-shop')),
      service.saveCollectionSchedule({ enabled: true, title: '店铺数据采集', time: '09:00', timeZone: 'Asia/Shanghai' }),
    ])
    const state = await service.getState()
    expect(state.shops).toHaveLength(1)
    expect(state.schedule?.scheduleId).toBeTypeOf('string')
  })

  it('keeps the saved shop when schedule sync fails', async () => {
    const storage = emptyStore()
    const schedule = scheduleHarness()
    const service = serviceWithSchedule(storage.store, schedule.backend)
    await service.saveCollectionSchedule({ enabled: true, title: '店铺数据采集', time: '09:00', timeZone: 'Asia/Shanghai' })
    schedule.edit.mockRejectedValueOnce(new Error('sync failed'))
    const saved = await service.saveShop(storedRequest('schedule-dirty-password'))
    expect(saved.shopName).toBe('测试店铺')
    await expect(service.resolveLoginAccount(saved.id)).resolves.toMatchObject({ password: 'schedule-dirty-password' })
  })

  it('rejects disabled or unknown shops when building a prompt', async () => {
    const service = serviceWithStore(emptyStore().store)
    await expect(service.resolveCollectionPrompt(['missing' as ShopId])).rejects.toBeInstanceOf(ShopManagementError)
    const prompt = buildCollectionPrompt({
      loginSkillName: 'platform-login',
      shops: [{ id: 'shop-1' as ShopId, platformId: PLATFORM_DOUYIN, categories: [CATEGORY_PRODUCT_SALES] }],
    })
    expect(prompt).toContain('platform-login')
    expect(prompt).not.toContain('saved-password')
  })

  it('drains queued mutations before closing the store', async () => {
    const storage = emptyStore()
    let release: (() => void) | undefined
    const gate = new Promise<void>((resolve) => { release = resolve })
    let saveCount = 0
    let closed = false
    const store: ShopStore = {
      load: () => storage.store.load(),
      save: async (document) => {
        saveCount++
        if (saveCount === 1) await gate
        await storage.store.save(document)
      },
      close: async () => { closed = true },
    }
    const ctx = new Context()
    const service = new ShopManagementService(ctx, { loginSkillName: 'platform-login' }, store)

    const saving = service.saveShop(storedRequest('drain-password'))
    const closing = ctx.fiber.dispose()
    await Promise.resolve()
    expect(closed).toBe(false)
    release?.()

    await expect(saving).resolves.toBeDefined()
    await closing
    expect(closed).toBe(true)
  })
})
