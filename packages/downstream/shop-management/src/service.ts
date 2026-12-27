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
  parseShopPassword,
  shopPasswordKey,
  shopPasswordRecord,
} from './credentials.ts'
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
  readonly shopId?: ShopId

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

  /**
   * @param ctx - Host context with the credential service.
   * @param config - local store path.
   * @param store - durable store override for tests.
   */
  constructor(ctx: Context, config: ShopManagementConfig, store: ShopStore = createShopStore(config.storeFile)) {
    super(ctx, 'shopManagement')
    if (config.storeFile.trim().length === 0) {
      throw new TypeError('shop-management: storeFile must not be empty')
    }
    this.store = store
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
    if (request.id === undefined && request.password === undefined) {
      throw new ShopManagementError('新增店铺必须填写密码', id)
    }
    const password = await this.coordinatePassword(id, request.password)
    const now = new Date().toISOString()
    const record: ShopRecord = {
      id,
      platformId: validatePlatform(request.platformId),
      accountTypeId: validateAccountType(request.accountTypeId),
      shopName: validateNonEmpty(request.shopName, '店铺名'),
      loginAccount: validateNonEmpty(request.loginAccount, '登录账号'),
      categories: validateCategories(request.categories),
      scheduledCollection: request.scheduledCollection === true,
      createdAt: now,
      updatedAt: now,
    }
    try {
      const document = await this.store.load()
      const existing = document.shops.find(shop => shop.id === id)
      if (existing === undefined && password === undefined) {
        throw new ShopManagementError('店铺不存在', id)
      }
      if (request.id === undefined && existing !== undefined) {
        throw new ShopManagementError('店铺标识冲突，请重试', id)
      }
      await this.store.save({
        ...document,
        shops: upsertShop(document.shops, {
          ...record,
          createdAt: existing?.createdAt ?? now,
        }),
      })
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
    if (!document.shops.some(shop => shop.id === id)) throw new ShopManagementError('店铺不存在', id)
    await this.credentials.deleteRecord(shopPasswordKey(id))
    await this.store.save({ ...document, shops: document.shops.filter(shop => shop.id !== id) })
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

  private get credentials(): CredentialProvider {
    return this.ctx.credentials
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
