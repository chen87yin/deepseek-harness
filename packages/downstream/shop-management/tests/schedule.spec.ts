import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { ShopManagementService } from '../src/service.ts'
import type { ShopStore } from '../src/store.ts'
import type { StoredShopDocument } from '../src/types.ts'

function storeWith(state: StoredShopDocument): { readonly store: ShopStore; value(): StoredShopDocument } {
  let current = state
  return {
    store: {
      load: async () => current,
      save: async (next) => { current = next },
    },
    value: () => current,
  }
}

function scheduleBackend() {
  const tasks = new Map<string, { readonly id: string; readonly prompt: string }>()
  const create = vi.fn(async (request: { readonly prompt: string }) => {
    const id = `schedule-${tasks.size + 1}`
    tasks.set(id, { id, prompt: request.prompt })
    return { id }
  })
  const edit = vi.fn(async (request: { readonly id: string; readonly action: string; readonly patch?: { readonly prompt?: string } }) => {
    if (request.action === 'delete') {
      tasks.delete(request.id)
      return { id: request.id, deleted: true }
    }
    const task = tasks.get(request.id)
    if (task === undefined) throw new Error('not found')
    tasks.set(request.id, { ...task, prompt: request.patch?.prompt ?? task.prompt })
    return { id: request.id }
  })
  return { create, edit, backend: { create, edit, list: async () => [...tasks.values()] } }
}

function serviceWithSchedule(store: ShopStore, backend: ReturnType<typeof scheduleBackend>['backend']): ShopManagementService {
  const ctx = new Context()
  ctx.provide('schedule', backend as never)
  return new ShopManagementService(ctx, { loginSkillName: 'platform-login' }, store)
}

describe('collection schedule', () => {
  it('recovers an orphaned schedule by its durable marker', async () => {
    const storage = storeWith({ version: 1, shops: [], schedule: null, scheduleDirty: false })
    const backend = scheduleBackend()
    const service = serviceWithSchedule(storage.store, backend.backend)
    await service.saveCollectionSchedule({ enabled: true, title: '店铺数据采集', time: '09:00', timeZone: 'Asia/Shanghai' })
    expect(backend.create).toHaveBeenCalledOnce()
    expect(storage.value().schedule?.scheduleKey).toBeTypeOf('string')
  })
})
