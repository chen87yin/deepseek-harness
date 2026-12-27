import type { Branded } from '@deepseek-ai/dsh-brand'

/** Stable identity of one locally configured shop. */
export type ShopId = Branded<'ShopId'>

/** Stable identity of one supported commerce platform. */
export type ShopPlatformId = Branded<'ShopPlatformId'>

/** Stable identity of one platform account type. */
export type AccountTypeId = Branded<'AccountTypeId'>

/** Stable identity of one collection category. */
export type CollectionCategoryId = Branded<'CollectionCategoryId'>

/** Non-secret configuration of one shop. */
export interface ShopRecord {
  /** Generated stable identity. */
  readonly id: ShopId
  /** Supported platform identity. */
  readonly platformId: ShopPlatformId
  /** Platform account type identity. */
  readonly accountTypeId: AccountTypeId
  /** User-facing shop name. */
  readonly shopName: string
  /** Platform login account name. */
  readonly loginAccount: string
  /** Categories selected for collection. */
  readonly categories: readonly CollectionCategoryId[]
  /** Whether scheduled collection is enabled for this shop. */
  readonly scheduledCollection: boolean
  /** Canonical ISO creation time. */
  readonly createdAt: string
  /** Canonical ISO latest update time. */
  readonly updatedAt: string
}

/** One shared daily collection schedule. */
export interface CollectionScheduleRecord {
  /** Whether the shared schedule is enabled. */
  readonly enabled: boolean
  /** Locale-owned task title supplied by the Client. */
  readonly title: string
  /** Local wall-clock time in HH:mm form. */
  readonly time: string
  /** IANA time zone used by the schedule. */
  readonly timeZone: string
  /** Existing Schedule task identity, populated by the Schedule integration. */
  readonly scheduleId?: string
  /** Durable reconciliation marker used while a Schedule task is being created or adopted. */
  readonly scheduleKey?: string
}

/** Complete persisted multi-shop configuration. */
export interface ShopDocument {
  /** Persisted document version. */
  readonly version: 1
  /** Configured shops. */
  readonly shops: readonly ShopRecord[]
  /** Shared schedule, or null while unconfigured. */
  readonly schedule: CollectionScheduleRecord | null
}
