import { mkdtempSync, rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { describe, expect, it, vi } from 'vitest'
import {
  ACCOUNT_TYPE_MERCHANT,
  CATEGORY_PRODUCT_SALES,
  PLATFORM_DOUYIN,
  PLATFORM_JD,
} from '../src/catalog.ts'
import { createShopStore, type ShopStore } from '../src/store.ts'
import { ShopManagementError, ShopManagementService, type ShopSaveRequest } from '../src/service.ts'
import { buildCollectionPrompt } from '../src/schedule.ts'
import type { CollectionCategoryId, ShopId } from '../src/types.ts'

interface CredentialHarness {
  readonly readRecord: ReturnType<typeof vi.fn>
  readonly modifyRecord: ReturnType<typeof vi.fn>
  readonly deleteRecord: ReturnType<typeof vi.fn>
  readonly listRecords: ReturnType<typeof vi.fn>
}

interface ScheduleHarness {
  readonly create: ReturnType<typeof vi.fn>
  readonly edit: ReturnType<typeof vi.fn>
  readonly list: ReturnType<typeof vi.fn>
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

function scheduleHarness(): ScheduleHarness {
  return {
    create: vi.fn(async (request: { readonly title: string }) => ({
      id: 'schedule-1',
      title: request.title,
      status: 'active',
    })),
    edit: vi.fn(async (request: { readonly id: string; readonly action: 'update' }) => ({
      id: request.id,
      code: 'schedule_not_found',
    })),
    list: vi.fn(async () => []),
  }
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

function serviceWithStore(
  store: ShopStore,
  credentials: CredentialHarness,
  schedule: ScheduleHarness,
): ShopManagementService {
  const ctx = new Context()
  ctx.provide('credentials', credentials as never)
  ctx.provide('schedule', schedule as never)
  return new ShopManagementService(ctx, { storeFile: join(tmpdir(), 'shops.json'), loginSkillName: 'platform-login' }, store)
}

function temporaryStore(): { readonly store: ShopStore; readonly file: string; dispose(): void } {
  const root = mkdtempSync(join(tmpdir(), 'shop-management-'))
  const file = join(root, 'shops.json')
  return { store: createShopStore(file), file, dispose: () => { rmSync(root, { recursive: true, force: true }) } }
}

describe('collection prompt', () => {
  it('builds a trigger prompt without passwords and puts login before platform queries', () => {
    const prompt = buildCollectionPrompt({
      loginSkillName: 'platform-login',
      shops: [{
        id: brandString<ShopId>('shop-1'),
        platformId: PLATFORM_JD,
        categories: [brandString<CollectionCategoryId>('trade-customer')],
      }],
    })
    expect(prompt).toContain('platform-login')
    expect(prompt).toContain('shop-1')
    expect(prompt).not.toContain('saved-password')
    expect(prompt.indexOf('login')).toBeLessThan(prompt.indexOf('dsh-chrome'))
  })
})

describe('collection schedule', () => {
  it('creates one Schedule task and updates it when enabled shops change', async () => {
    const storage = temporaryStore()
    const credentials = credentialHarness()
    const schedule = scheduleHarness()
    const service = serviceWithStore(storage.store, credentials, schedule)
    try {
      const created = await service.saveShop(request())
      await service.saveCollectionSchedule({
        enabled: true,
        time: '09:00',
        timeZone: 'Asia/Shanghai',
        title: '店铺数据采集',
      })
      expect(schedule.create).toHaveBeenCalledOnce()
      expect(schedule.create).toHaveBeenCalledWith(expect.objectContaining({ title: '店铺数据采集' }))

      await service.saveShop({ ...request(), id: created.id, shopName: '改名店铺' })
      expect(schedule.edit).toHaveBeenCalledWith(expect.objectContaining({ action: 'update' }))
    } finally {
      storage.dispose()
    }
  })

  it('removes a newly created Schedule task when the local schedule save fails and succeeds on retry', async () => {
    const storage = temporaryStore()
    const credentials = credentialHarness()
    const deleted: string[] = []
    const schedule: ScheduleHarness = {
      create: vi.fn(async () => ({ id: deleted.length === 0 ? 'schedule-first' : 'schedule-second' })),
      edit: vi.fn(async (request: { readonly id: string; readonly action: string }) => {
        if (request.action === 'delete') deleted.push(request.id)
        return { id: request.id, code: 'ok' }
      }),
      list: vi.fn(async () => []),
    }
    let fail = true
    const store: ShopStore = {
      load: async () => storage.store.load(),
      save: async (document) => {
        if (fail && document.schedule?.scheduleId !== undefined) {
          fail = false
          throw new Error('schedule write failed')
        }
        await storage.store.save(document)
      },
    }
    const service = serviceWithStore(store, credentials, schedule)
    try {
      await expect(service.saveCollectionSchedule({
        enabled: true,
        time: '09:00',
        timeZone: 'Asia/Shanghai',
        title: '店铺数据采集',
      })).rejects.toBeInstanceOf(ShopManagementError)
      expect(deleted).toEqual(['schedule-first'])

      const saved = await service.saveCollectionSchedule({
        enabled: true,
        time: '09:00',
        timeZone: 'Asia/Shanghai',
        title: '店铺数据采集',
      })
      expect(saved.scheduleId).toBe('schedule-second')
      expect(schedule.create).toHaveBeenCalledTimes(2)
      expect((await service.getState()).schedule?.scheduleId).toBe('schedule-second')
    } finally {
      storage.dispose()
    }
  })

  it('recovers an orphaned Schedule task by durable marker when rollback deletion fails', async () => {
    const storage = temporaryStore()
    const credentials = credentialHarness()
    const created: Array<{ readonly id: string; readonly prompt: string }> = []
    const schedule: ScheduleHarness = {
      create: vi.fn(async (request: { readonly prompt: string }) => {
        const id = `schedule-${created.length + 1}`
        created.push({ id, prompt: request.prompt })
        return { id }
      }),
      edit: vi.fn(async (request: { readonly action: string }) => {
        if (request.action === 'delete') throw new Error('rollback unavailable')
        return { id: 'orphan', code: 'ok' }
      }),
      list: vi.fn(async () => created),
    }
    let failIdSave = true
    const store: ShopStore = {
      load: async () => storage.store.load(),
      save: async (document) => {
        if (failIdSave && document.schedule?.scheduleId !== undefined) {
          failIdSave = false
          throw new Error('schedule id save failed')
        }
        await storage.store.save(document)
      },
    }
    const service = serviceWithStore(store, credentials, schedule)
    try {
      await expect(service.saveCollectionSchedule({
        enabled: true,
        time: '09:00',
        timeZone: 'Asia/Shanghai',
        title: '店铺数据采集',
      })).rejects.toBeInstanceOf(ShopManagementError)

      const recovered = serviceWithStore(storage.store, credentials, schedule)
      const saved = await recovered.saveCollectionSchedule({
        enabled: true,
        time: '09:00',
        timeZone: 'Asia/Shanghai',
        title: '店铺数据采集',
      })
      expect(saved.scheduleId).toBe('schedule-1')
      expect(schedule.create).toHaveBeenCalledOnce()
      expect(schedule.list).toHaveBeenCalled()
      expect(schedule.edit).toHaveBeenCalledWith(expect.objectContaining({ action: 'update' }))
    } finally {
      storage.dispose()
    }
  })

  it('reads a previous same-version schedule that has no title', async () => {
    const storage = temporaryStore()
    try {
      await writeFile(storage.file, JSON.stringify({
        version: 1,
        shops: [],
        schedule: {
          enabled: true,
          time: '09:00',
          timeZone: 'Asia/Shanghai',
          scheduleId: 'schedule-legacy',
        },
      }))
      const document = await storage.store.load()
      expect(document.schedule).toMatchObject({
        enabled: true,
        time: '09:00',
        timeZone: 'Asia/Shanghai',
        scheduleId: 'schedule-legacy',
        title: '',
      })
    } finally {
      storage.dispose()
    }
  })
})
