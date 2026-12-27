import { readFile } from 'node:fs/promises'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { ACCOUNT_TYPE_IDS, COLLECTION_CATEGORY_IDS, SHOP_PLATFORM_IDS } from './catalog.ts'
import type {
  AccountTypeId,
  CollectionCategoryId,
  CollectionScheduleRecord,
  ShopDocument,
  ShopId,
  ShopPlatformId,
  ShopRecord,
} from './types.ts'

const EMPTY_DOCUMENT: ShopDocument = Object.freeze({ version: 1, shops: [], schedule: null })

/** Validate and normalize one shop record read from the durable document. */
function parseShop(value: unknown): ShopRecord {
  if (typeof value !== 'object' || value === null) throw new Error('shop-management: invalid shop record')
  const record = value as Record<string, unknown>
  if (typeof record.id !== 'string' || record.id.length === 0) throw new Error('shop-management: invalid shop id')
  if (!SHOP_PLATFORM_IDS.includes(record.platformId as ShopPlatformId)) {
    throw new Error('shop-management: unsupported platform id')
  }
  if (!ACCOUNT_TYPE_IDS.includes(record.accountTypeId as AccountTypeId)) {
    throw new Error('shop-management: unsupported account type id')
  }
  if (typeof record.shopName !== 'string' || record.shopName.trim().length === 0) {
    throw new Error('shop-management: invalid shop name')
  }
  if (typeof record.loginAccount !== 'string' || record.loginAccount.trim().length === 0) {
    throw new Error('shop-management: invalid login account')
  }
  if (!Array.isArray(record.categories)
    || record.categories.some(category => !COLLECTION_CATEGORY_IDS.includes(category as CollectionCategoryId))) {
    throw new Error('shop-management: invalid collection category id')
  }
  if (typeof record.scheduledCollection !== 'boolean') {
    throw new Error('shop-management: invalid scheduled collection flag')
  }
  if (record.deleting !== undefined && record.deleting !== true) {
    throw new Error('shop-management: invalid deleting flag')
  }
  const createdAt = parseTimestamp(record.createdAt, 'createdAt')
  const updatedAt = parseTimestamp(record.updatedAt, 'updatedAt')
  return {
    id: record.id as ShopId,
    platformId: record.platformId as ShopPlatformId,
    accountTypeId: record.accountTypeId as AccountTypeId,
    shopName: record.shopName,
    loginAccount: record.loginAccount,
    categories: [...record.categories as readonly CollectionCategoryId[]],
    scheduledCollection: record.scheduledCollection,
    createdAt,
    updatedAt,
    ...record.deleting === true ? { deleting: true as const } : {},
  }
}

/** Validate one canonical ISO timestamp. */
function parseTimestamp(value: unknown, field: string): string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) {
    throw new Error(`shop-management: invalid ${field}`)
  }
  return value
}

/** Validate one shared schedule record read from the durable document. */
function parseSchedule(value: unknown): CollectionScheduleRecord | null {
  if (value === null) return null
  if (typeof value !== 'object') throw new Error('shop-management: invalid schedule')
  const record = value as Record<string, unknown>
  if (typeof record.enabled !== 'boolean') throw new Error('shop-management: invalid schedule enabled flag')
  if (record.title !== undefined && (typeof record.title !== 'string' || record.title.trim().length === 0)) {
    throw new Error('shop-management: invalid schedule title')
  }
  if (typeof record.time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(record.time)) {
    throw new Error('shop-management: invalid schedule time')
  }
  if (typeof record.timeZone !== 'string' || record.timeZone.trim().length === 0) {
    throw new Error('shop-management: invalid schedule time zone')
  }
  if (record.scheduleId !== undefined && (typeof record.scheduleId !== 'string' || record.scheduleId.length === 0)) {
    throw new Error('shop-management: invalid schedule id')
  }
  if (record.scheduleKey !== undefined && (typeof record.scheduleKey !== 'string' || record.scheduleKey.length === 0)) {
    throw new Error('shop-management: invalid schedule key')
  }
  return {
    enabled: record.enabled,
    title: record.title === undefined ? '' : record.title,
    time: record.time,
    timeZone: record.timeZone,
    ...record.scheduleId === undefined ? {} : { scheduleId: record.scheduleId },
    ...record.scheduleKey === undefined ? {} : { scheduleKey: record.scheduleKey },
  }
}

/** Parse and validate the complete durable document. */
function parseDocument(text: string): ShopDocument {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    throw new Error('shop-management: invalid JSON document', { cause: error })
  }
  if (typeof value !== 'object' || value === null) throw new Error('shop-management: invalid document')
  const document = value as Record<string, unknown>
  if (document.version !== 1) throw new Error('shop-management: unsupported document version')
  if (!Array.isArray(document.shops)) throw new Error('shop-management: invalid shop list')
  if (document.scheduleDirty !== undefined && typeof document.scheduleDirty !== 'boolean') {
    throw new Error('shop-management: invalid schedule dirty flag')
  }
  return {
    version: 1,
    shops: document.shops.map(parseShop),
    schedule: parseSchedule(document.schedule),
    ...document.scheduleDirty === true ? { scheduleDirty: true as const } : {},
  }
}

/** Durable multi-shop configuration reader and writer. */
export interface ShopStore {
  /** Read the current document, or an empty document when none exists. */
  load(): Promise<ShopDocument>
  /** Atomically replace the document after validation. */
  save(document: ShopDocument): Promise<void>
}

/**
 * Open the atomic JSON store for one file.
 * @param file - absolute path to the shop document.
 * @returns the durable store.
 */
export function createShopStore(file: string): ShopStore {
  return {
    async load() {
      let text: string
      try {
        text = await readFile(file, 'utf8')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return EMPTY_DOCUMENT
        throw error
      }
      return parseDocument(text)
    },
    async save(document) {
      const parsed = parseDocument(JSON.stringify(document))
      await writeFileAtomic(file, `${JSON.stringify(parsed, null, 2)}\n`, { mode: 0o600, dirMode: 0o700 })
    },
  }
}
