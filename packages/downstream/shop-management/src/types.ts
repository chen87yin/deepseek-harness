import type { Branded } from '@deepseek-ai/dsh-brand'

/** Stable identity of one locally configured shop. */
export type ShopId = Branded<'ShopId'>

/** Stable identity of one supported commerce platform. */
export type ShopPlatformId = Branded<'ShopPlatformId'>

/** Stable identity of one platform account type. */
export type AccountTypeId = Branded<'AccountTypeId'>

/** Stable identity of one collection category. */
export type CollectionCategoryId = Branded<'CollectionCategoryId'>

/** One installed Google Chrome executable result. */
export type ChromeDetectionResult =
  | { readonly installed: false }
  | { readonly installed: true; readonly version: string }

/** Read-only result of checking whether a configured shop is logged in. */
export type ShopLoginStatus = 'logged-in' | 'login-required' | 'unavailable'

/** Client request accepted when saving the shared collection schedule. */
export interface SaveCollectionScheduleRequest {
  /** Whether the shared schedule is enabled. */
  readonly enabled: boolean
  /** Locale-owned task title supplied by the Client. */
  readonly title: string
  /** Local wall-clock time in HH:mm form. */
  readonly time: string
  /** IANA time zone used by the schedule. */
  readonly timeZone: string
}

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
  /** True while a deletion is awaiting credential cleanup. */
  readonly deleting?: true
}

/** Complete persisted shop record, including the platform login password. */
export interface StoredShopRecord extends ShopRecord {
  /** Platform login password; never projected to Client Remote results. */
  readonly password: string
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

/** Complete persisted multi-shop configuration. */
export interface StoredShopDocument {
  /** Persisted document version. */
  readonly version: 1
  /** Configured shops. */
  readonly shops: readonly StoredShopRecord[]
  /** Shared schedule, or null while unconfigured. */
  readonly schedule: CollectionScheduleRecord | null
  /** True while a saved shop changed but its Schedule prompt has not synced. */
  readonly scheduleDirty?: boolean
}

/** Client-safe document projected from stored state. */
export interface ShopDocument {
  /** Persisted document version. */
  readonly version: 1
  /** Configured shops. */
  readonly shops: readonly ShopRecord[]
  /** Shared schedule, or null while unconfigured. */
  readonly schedule: CollectionScheduleRecord | null
  /** True while a saved shop changed but its Schedule prompt has not synced. */
  readonly scheduleDirty?: boolean
}
