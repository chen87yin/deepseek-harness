/** Host multi-shop configuration service over the local durable store. */

import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { CredentialProvider } from '@deepseek-ai/dsh-credentials'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import {
  ACCOUNT_TYPE_IDS,
  COLLECTION_CATEGORY_IDS,
  SHOP_PLATFORM_IDS,
} from './catalog.ts'
import {
  defaultChromeDiscoveryInternals,
  detectGoogleChrome,
  type ChromeDetectionResult,
} from './chrome.ts'
import {
  parseShopPassword,
  shopPasswordKey,
  shopPasswordRecord,
} from './credentials.ts'
import type { ShopLoginStatus } from './login-integration.ts'
import {
  buildCollectionPrompt,
  buildCollectionScheduleTaskRequest,
  collectionPromptShops,
  type CollectionScheduleBackend,
  type SaveCollectionScheduleRequest,
} from './schedule.ts'
import { createShopStore, type ShopStore } from './store.ts'
import type {
  AccountTypeId,
  CollectionCategoryId,
  CollectionScheduleRecord,
  ShopId,
  ShopPlatformId,
  ShopRecord,
} from './types.ts'

/** Local deployment settings for the shop-management service. */
export interface ShopManagementConfig {
  /** Absolute path of the durable shop document. */
  readonly storeFile: string
  /** Configured login skill name placed in collection trigger prompts. */
  readonly loginSkillName: string
}

/** Non-secret Client state produced by the service. */
export interface ShopManagementState {
  /** Configured shops. */
  readonly shops: readonly ShopRecord[]
  /** Shared schedule, or null while unconfigured. */
  readonly schedule: CollectionScheduleRecord | null
}

/** Client request accepted when creating or replacing one shop. */
export interface ShopSaveRequest {
  /** Stable identity for update or retry; omitted for a new shop. */
  readonly id?: ShopId
  /** Supported platform identity. */
  readonly platformId: ShopPlatformId
  /** Platform account type identity. */
  readonly accountTypeId: AccountTypeId
  /** User-facing shop name. */
  readonly shopName: string
  /** Platform login account name. */
  readonly loginAccount: string
  /** New or replacement password; omitted on edits that keep the current value. */
  readonly password?: string
  /** Selected collection categories. */
  readonly categories: readonly CollectionCategoryId[]
  /** Whether scheduled collection is enabled. */
  readonly scheduledCollection: boolean
}

/** Host-only login input resolved for the independent login skill. */
export interface ResolvedLoginAccount {
  /** The shop identity. */
  readonly shopId: ShopId
  /** Supported platform identity. */
  readonly platformId: ShopPlatformId
  /** Platform account type identity. */
  readonly accountTypeId: AccountTypeId
  /** Platform login account name. */
  readonly loginAccount: string
  /** The saved platform password; never returned through a Remote method. */
  readonly password: string
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Local multi-shop configuration and collection orchestration. */
    shopManagement: ShopManagementService
  }
}

/** Stable failure with the retry identity of an in-progress create or edit. */
export class ShopManagementError extends Error {
  /** Shop identity to reuse on the retry request. */
  readonly shopId?: ShopId | undefined

  /**
   * @param message - safe diagnostic without credential values.
   * @param shopId - retry identity, when one exists.
   */
  constructor(message: string, shopId?: ShopId) {
    super(message)
    this.name = 'ShopManagementError'
    this.shopId = shopId
  }
}

/** Host multi-shop configuration capability exposed to the Client through Remote methods. */
export class ShopManagementService extends TypertRemoteService {
  static inject = ['credentials']
  private readonly store: ShopStore
  private readonly loginSkillName: string
  private readonly chromeDetect: typeof detectGoogleChrome

  /**
   * @param ctx - Host context with the credential service.
   * @param config - local store path.
   * @param store - durable store override for tests.
   */
  constructor(
    ctx: Context,
    config: ShopManagementConfig,
    store: ShopStore = createShopStore(config.storeFile),
    chromeDetect: typeof detectGoogleChrome = detectGoogleChrome,
  ) {
    super(ctx, 'shopManagement')
    if (config.storeFile.trim().length === 0) {
      throw new TypeError('shop-management: storeFile must not be empty')
    }
    if (config.loginSkillName.trim().length === 0) {
      throw new TypeError('shop-management: loginSkillName must not be empty')
    }
    this.store = store
    this.loginSkillName = config.loginSkillName.trim()
    this.chromeDetect = chromeDetect
  }

  /**
   * Load the non-secret shop and schedule state.
   * @returns the current Client state.
   */
  @Remote
  async getState(): Promise<ShopManagementState> {
    const document = await this.store.load()
    return { shops: [...document.shops], schedule: document.schedule }
  }

  /**
   * Create or replace one shop and coordinate its stored password.
   * @param request - non-secret shop fields and optional password.
   * @returns the accepted shop record.
   */
  @Remote
  async saveShop(request: ShopSaveRequest): Promise<ShopRecord> {
    const id = request.id ?? newShopId()
    const now = new Date().toISOString()
    const record: ShopRecord = {
      id,
      platformId: validatePlatform(request.platformId),
      accountTypeId: validateAccountType(request.accountTypeId),
      shopName: validateNonEmpty(request.shopName, '店铺名'),
      loginAccount: validateNonEmpty(request.loginAccount, '登录账号'),
      categories: validateCategories(request.categories),
      scheduledCollection: request.scheduledCollection,
      createdAt: now,
      updatedAt: now,
    }
    const document = await this.store.load()
    const existing = document.shops.find(shop => shop.id === id)
    if (existing === undefined && request.password === undefined) {
      throw new ShopManagementError('店铺不存在或缺少密码', id)
    }
    if (request.id === undefined && existing !== undefined) {
      throw new ShopManagementError('店铺标识冲突，请重试', id)
    }
    await this.coordinatePassword(id, request.password)
    try {
      const nextDocument = {
        ...document,
        shops: upsertShop(document.shops, {
          ...record,
          createdAt: existing?.createdAt ?? now,
        }),
      }
      await this.store.save({
        ...nextDocument,
      })
      await this.syncSchedulePrompt(nextDocument)
    } catch (error) {
      if (error instanceof ShopManagementError) throw error
      throw new ShopManagementError('保存店铺失败，请重试', id)
    }
    return record
  }

  /**
   * Delete one shop and its stored password.
   * @param id - shop to delete.
   */
  @Remote
  async deleteShop(id: ShopId): Promise<void> {
    const document = await this.store.load()
    const remaining = document.shops.filter(shop => shop.id !== id)
    if (remaining.length !== document.shops.length) {
      await this.store.save({ ...document, shops: remaining })
    }
    await this.credentials.deleteRecord(shopPasswordKey(id))
  }

  /**
   * Inspect each shop's transient login state without invoking login.
   * @returns one status per shop; unavailable when the inspector is absent or fails.
   */
  @Remote
  async inspectLoginStatuses(): Promise<Readonly<Record<string, ShopLoginStatus>>> {
    const document = await this.store.load()
    const inspector = this.ctx.get('shopLoginInspector')
    const result: Record<string, ShopLoginStatus> = {}
    for (const shop of document.shops) {
      if (inspector === undefined) {
        result[shop.id] = 'unavailable'
        continue
      }
      try {
        result[shop.id] = await inspector.inspect({
          shopId: shop.id,
          platformId: shop.platformId,
          accountTypeId: shop.accountTypeId,
          loginAccount: shop.loginAccount,
        })
      } catch {
        result[shop.id] = 'unavailable'
      }
    }
    return result
  }

  /**
   * Build an immediate collection prompt for the selected shops.
   * @param shopIds - shop identities to include.
   * @returns the trigger prompt without passwords or login accounts.
   */
  @Remote
  async resolveCollectionPrompt(shopIds: readonly ShopId[]): Promise<string> {
    if (shopIds.length === 0) throw new ShopManagementError('SHOP_MANAGEMENT_NO_SHOPS_SELECTED')
    const document = await this.store.load()
    const byId = new Map(document.shops.map(shop => [shop.id, shop]))
    const selected = shopIds.map((shopId) => {
      const shop = byId.get(shopId)
      if (shop === undefined || !shop.scheduledCollection) {
        throw new ShopManagementError('SHOP_MANAGEMENT_SHOP_NOT_FOUND_OR_DISABLED')
      }
      return shop
    })
    return buildCollectionPrompt({
      loginSkillName: this.loginSkillName,
      shops: selected.map(shop => ({
        id: shop.id,
        platformId: shop.platformId,
        categories: shop.categories,
      })),
    })
  }

  /**
   * Create or update one shared Schedule task for enabled shops.
   * @param request - enabled state, local time, and IANA time zone.
   * @returns the persisted schedule record.
   */
  @Remote
  async saveCollectionSchedule(request: SaveCollectionScheduleRequest): Promise<CollectionScheduleRecord> {
    const title = validateNonEmpty(request.title, '任务名称')
    const time = validateScheduleTime(request.time)
    const timeZone = validateNonEmpty(request.timeZone, '时区')
    const enabled = request.enabled
    const document = await this.store.load()
    const backend = this.scheduleBackend()
    const previous = document.schedule
    let schedule: CollectionScheduleRecord = {
      enabled,
      title,
      time,
      timeZone,
      ...previous?.scheduleId === undefined ? {} : { scheduleId: previous.scheduleId },
      ...previous?.scheduleKey === undefined ? {} : { scheduleKey: previous.scheduleKey },
    }
    if (enabled) {
      if (backend === undefined) throw new ShopManagementError('定时服务不可用')
      if (schedule.scheduleId === undefined) {
        const scheduleKey = schedule.scheduleKey ?? newScheduleKey()
        schedule = { ...schedule, scheduleKey }
        await this.store.save({ ...document, schedule })
        const task = buildCollectionScheduleTaskRequest({
          title,
          time,
          timeZone,
          loginSkillName: this.loginSkillName,
          shops: collectionPromptShops(document.shops),
          scheduleKey,
        })
        const orphan = await this.findOrphanedTask(backend, scheduleKey)
        if (orphan === undefined) {
          const created = await backend.create(task)
          schedule = { ...schedule, scheduleId: created.id }
        } else {
          await backend.edit({
            id: orphan.id,
            action: 'update',
            patch: { title: task.title, prompt: task.prompt, timing: task.timing, active: true },
          })
          schedule = { ...schedule, scheduleId: orphan.id }
        }
      } else {
        const task = buildCollectionScheduleTaskRequest({
          title,
          time,
          timeZone,
          loginSkillName: this.loginSkillName,
          shops: collectionPromptShops(document.shops),
        })
        await backend.edit({
          id: schedule.scheduleId,
          action: 'update',
          patch: { title: task.title, prompt: task.prompt, timing: task.timing, active: true },
        })
      }
    } else if (schedule.scheduleId !== undefined) {
      if (backend === undefined) throw new ShopManagementError('定时服务不可用')
      await backend.edit({ id: schedule.scheduleId, action: 'update', patch: { active: false } })
    } else if (backend !== undefined && schedule.scheduleKey !== undefined) {
      const orphan = await this.findOrphanedTask(backend, schedule.scheduleKey)
      if (orphan !== undefined) await backend.edit({ id: orphan.id, action: 'delete' })
    }
    try {
      await this.store.save({ ...document, schedule })
    } catch (error) {
      if (schedule.scheduleId !== undefined && document.schedule?.scheduleId === undefined) {
        try {
          await backend?.edit({ id: schedule.scheduleId, action: 'delete' })
        } catch {
          throw new ShopManagementError('保存采集计划失败，且未能清理已创建的定时任务，请重试')
        }
      }
      if (error instanceof ShopManagementError) throw error
      throw new ShopManagementError('保存采集计划失败，请重试')
    }
    return schedule
  }

  /**
   * Resolve one shop's complete login input for the Host-side login skill.
   * @param shopId - configured shop identity.
   * @returns platform, account, and saved password, or undefined when the shop is absent.
   */
  async resolveLoginAccount(shopId: ShopId): Promise<ResolvedLoginAccount | undefined> {
    const shop = (await this.store.load()).shops.find(item => item.id === shopId)
    if (shop === undefined) return undefined
    const password = parseShopPassword(await this.credentials.readRecord(shopPasswordKey(shopId)))
    if (password === undefined) return undefined
    return {
      shopId: shop.id,
      platformId: shop.platformId,
      accountTypeId: shop.accountTypeId,
      loginAccount: shop.loginAccount,
      password,
    }
  }

  /**
   * Detect whether Google Chrome is installed and report its version.
   * @returns a read-only host discovery result.
   */
  @Remote
  async getChrome(): Promise<ChromeDetectionResult> {
    return await this.chromeDetect(defaultChromeDiscoveryInternals())
  }

  private get credentials(): CredentialProvider {
    return this.ctx.credentials
  }

  private scheduleBackend(): CollectionScheduleBackend | undefined {
    return this.ctx.get('schedule') as CollectionScheduleBackend | undefined
  }

  private async syncSchedulePrompt(document: {
    readonly shops: readonly ShopRecord[]
    readonly schedule: CollectionScheduleRecord | null
  }): Promise<void> {
    const schedule = document.schedule
    if (schedule?.scheduleId === undefined || !schedule.enabled) return
    const backend = this.scheduleBackend()
    if (backend === undefined) throw new ShopManagementError('店铺已保存，但采集计划同步服务不可用')
    const task = buildCollectionScheduleTaskRequest({
      title: schedule.title,
      time: schedule.time,
      timeZone: schedule.timeZone,
      loginSkillName: this.loginSkillName,
      shops: collectionPromptShops(document.shops),
    })
    try {
      await backend.edit({
        id: schedule.scheduleId,
        action: 'update',
        patch: {
          ...schedule.title.length === 0 ? {} : { title: task.title },
          prompt: task.prompt,
        },
      })
    } catch (error) {
      if (error instanceof ShopManagementError) throw error
      throw new ShopManagementError('店铺已保存，但采集计划同步失败，请重试')
    }
  }

  private async findOrphanedTask(
    backend: CollectionScheduleBackend,
    scheduleKey: string,
  ): Promise<{ readonly id: string } | undefined> {
    const tasks = await backend.list()
    return tasks.find(task => task.prompt?.includes(`scheduleKey: ${scheduleKey}`))
  }

  private async coordinatePassword(id: ShopId, password: string | undefined): Promise<string | undefined> {
    if (password === undefined) return undefined
    const validated = validatePassword(password)
    await this.credentials.modifyRecord(shopPasswordKey(id), () => Promise.resolve(shopPasswordRecord(validated)))
    return validated
  }
}

function newShopId(): ShopId {
  return brandString<ShopId>(`shop-${randomUUID()}`)
}

function newScheduleKey(): string {
  return `schedule-${randomUUID()}`
}

function upsertShop(shops: readonly ShopRecord[], next: ShopRecord): readonly ShopRecord[] {
  const remaining = shops.filter(shop => shop.id !== next.id)
  return [...remaining, next]
}

function validatePlatform(value: ShopPlatformId): ShopPlatformId {
  if (!SHOP_PLATFORM_IDS.includes(value)) throw new ShopManagementError('不支持的平台')
  return value
}

function validateAccountType(value: AccountTypeId): AccountTypeId {
  if (!ACCOUNT_TYPE_IDS.includes(value)) throw new ShopManagementError('不支持的账号类型')
  return value
}

function validateCategories(value: readonly CollectionCategoryId[]): readonly CollectionCategoryId[] {
  if (value.length === 0) throw new ShopManagementError('至少选择一项采集内容')
  const unique = [...new Set(value)]
  if (unique.some(category => !COLLECTION_CATEGORY_IDS.includes(category))) {
    throw new ShopManagementError('采集内容无效')
  }
  return unique
}

function validateNonEmpty(value: string, field: string): string {
  const trimmed = value.trim()
  if (trimmed.length === 0) throw new ShopManagementError(`${field}不能为空`)
  return trimmed
}

function validatePassword(value: string): string {
  if (value.length === 0) throw new ShopManagementError('密码不能为空')
  return value
}

function validateScheduleTime(value: string): string {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(value)) {
    throw new ShopManagementError('采集时间无效')
  }
  return value
}

export default ShopManagementService
