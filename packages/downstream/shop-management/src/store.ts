/** SQLite-backed single-record multi-shop state.
 *
 * One domain table row contains every shop, platform password, collection
 * category selection, shared schedule, and schedule-dirty flag. The domain
 * write chain serializes record writes and commits to the SQLite backend
 * before changing memory, so a save is either fully applied or not applied.
 */

import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { defineDomain, type Domain } from '@deepseek-ai/dsh-storage-domain'
import { z } from 'zod'
import { ACCOUNT_TYPE_IDS, COLLECTION_CATEGORY_IDS, SHOP_PLATFORM_IDS } from './catalog.ts'
import type {
  AccountTypeId,
  CollectionCategoryId,
  CollectionScheduleRecord,
  ShopDocument,
  ShopId,
  ShopPlatformId,
  ShopRecord,
  StoredShopDocument,
  StoredShopRecord,
} from './types.ts'

/** Stable table key for the single complete state record. */
export const SHOP_STATE_KEY = 'current' as const

/** Canonical millisecond UTC timestamp. */
const timestampSchema = z.string().refine((value) => {
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) && new Date(value).toISOString() === value
}, 'Expected a canonical ISO timestamp')

const shopIdSchema = z.string().min(1).transform(brandString<ShopId>)
const platformSchema = z.string()
  .refine(value => SHOP_PLATFORM_IDS.includes(value as ShopPlatformId))
  .transform(brandString<ShopPlatformId>)
const accountTypeSchema = z.string()
  .refine(value => ACCOUNT_TYPE_IDS.includes(value as AccountTypeId))
  .transform(brandString<AccountTypeId>)
const categorySchema = z.string()
  .refine(value => COLLECTION_CATEGORY_IDS.includes(value as CollectionCategoryId))
  .transform(brandString<CollectionCategoryId>)

/** Complete stored state, including platform login passwords. */
const shopStateObjectSchema = z.object({
  version: z.literal(1),
  shops: z.array(z.object({
    id: shopIdSchema,
    platformId: platformSchema,
    accountTypeId: accountTypeSchema,
    shopName: z.string().min(1),
    loginAccount: z.string().min(1),
    password: z.string().min(1),
    categories: z.array(categorySchema).min(1),
    scheduledCollection: z.boolean(),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
  }).strict()),
  schedule: z.object({
    enabled: z.boolean(),
    title: z.string(),
    time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u),
    timeZone: z.string().min(1),
    scheduleId: z.string().min(1).optional(),
    scheduleKey: z.string().min(1).optional(),
  }).strict().nullable(),
  scheduleDirty: z.boolean().optional(),
}).strict()

/** Validated complete stored state. */
export type ShopState = StoredShopDocument

/** Validated persisted state, normalized to the Host-owned document type. */
export const shopStateSchema: z.ZodType<StoredShopDocument> = shopStateObjectSchema.transform(value => ({
  version: value.version,
  shops: value.shops,
  schedule: value.schedule === null
    ? null
    : {
      enabled: value.schedule.enabled,
      title: value.schedule.title,
      time: value.schedule.time,
      timeZone: value.schedule.timeZone,
      ...value.schedule.scheduleId === undefined ? {} : { scheduleId: value.schedule.scheduleId },
      ...value.schedule.scheduleKey === undefined ? {} : { scheduleKey: value.schedule.scheduleKey },
    },
  ...value.scheduleDirty === undefined ? {} : { scheduleDirty: value.scheduleDirty },
}))

/** The single shop-management storage domain. */
export const shopManagementDomain = defineDomain({
  name: 'shop_management',
  version: 1,
  tables: {
    state: { valueSchema: shopStateSchema },
  },
})

/** Durable complete-state reader and writer used by the service. */
export interface ShopStore {
  /** Read the current complete state, or an empty state when none exists. */
  load(): Promise<StoredShopDocument>
  /** Replace the current complete state in one durable domain write. */
  save(document: StoredShopDocument): Promise<void>
  /** Close the underlying domain when the store owns its lifecycle. */
  close?(): Promise<void>
}

const EMPTY_STATE: StoredShopDocument = Object.freeze({ version: 1, shops: [], schedule: null })

/**
 * Open the shop-management domain lazily and expose one complete-state
 * read/write surface. The domain handle is owned by the returned store.
 * @param ctx - Host context mounting `ctx.storageDomain`.
 * @returns a SQLite-backed `ShopStore`.
 */
export function createShopStore(ctx: Context): ShopStore {
  let open: Promise<Domain<typeof shopManagementDomain>> | undefined
  let handle: Domain<typeof shopManagementDomain> | undefined
  const domain = (): Promise<Domain<typeof shopManagementDomain>> => {
    open ??= ctx.storageDomain.open(shopManagementDomain).then((value) => {
      handle = value
      return value
    })
    return open
  }
  return {
    async load() {
      const table = (await domain()).table('state')
      return toStoredState(table.get(SHOP_STATE_KEY) ?? EMPTY_STATE)
    },
    async save(document) {
      const table = (await domain()).table('state')
      const value = toStoredState(document)
      if (table.get(SHOP_STATE_KEY) === undefined) {
        await table.put(SHOP_STATE_KEY, value)
      } else {
        await table.update(SHOP_STATE_KEY, () => value)
      }
    },
    async close() {
      await handle?.close()
    },
  }
}

/** Project stored state to a Client-safe view without passwords. */
export function publicDocument(document: StoredShopDocument): ShopDocument {
  return {
    version: document.version,
    shops: document.shops.map(({ password: _password, ...shop }) => shop),
    schedule: document.schedule,
  }
}

function toStoredState(value: StoredShopDocument): StoredShopDocument {
  return shopStateSchema.parse(value)
}

export type { CollectionScheduleRecord, ShopDocument, ShopId, ShopPlatformId, ShopRecord, StoredShopRecord }
