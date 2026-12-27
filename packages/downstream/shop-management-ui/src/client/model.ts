/** Transient Settings page model over the Host shop-management Remote. */

import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'

/** Generated Remote outcome envelope. */
export type ShopRemoteResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: { readonly message: string } }

/** Read-only login inspection result. */
export type ShopLoginStatus = 'logged-in' | 'login-required' | 'unavailable'

/** Non-secret shop record projected to the Client. */
export interface ShopRecord {
  readonly id: string
  readonly platformId: string
  readonly accountTypeId: string
  readonly shopName: string
  readonly loginAccount: string
  readonly categories: readonly string[]
  readonly scheduledCollection: boolean
  readonly createdAt: string
  readonly updatedAt: string
}

/** Shared daily collection schedule. */
export interface CollectionScheduleRecord {
  readonly enabled: boolean
  readonly title: string
  readonly time: string
  readonly timeZone: string
  readonly scheduleId?: string
  readonly scheduleKey?: string
}

/** Non-secret Host state. */
export interface ShopManagementState {
  readonly shops: readonly ShopRecord[]
  readonly schedule: CollectionScheduleRecord | null
}

/** Create or replacement request with an optional password. */
export interface ShopSaveRequest {
  readonly id?: string
  readonly platformId: string
  readonly accountTypeId: string
  readonly shopName: string
  readonly loginAccount: string
  readonly password?: string
  readonly categories: readonly string[]
  readonly scheduledCollection: boolean
}

/** Shared schedule request. */
export interface SaveCollectionScheduleRequest {
  readonly enabled: boolean
  readonly title: string
  readonly time: string
  readonly timeZone: string
}

/** Installed Google Chrome result. */
export type ChromeDetectionResult =
  | { readonly installed: false }
  | { readonly installed: true; readonly version: string }

/** Host shop-management methods consumed by the Settings page. */
export interface ShopManagementRemote {
  getState(): Promise<ShopRemoteResult<ShopManagementState>>
  saveShop(request: ShopSaveRequest): Promise<ShopRemoteResult<ShopRecord>>
  deleteShop(id: string): Promise<ShopRemoteResult<void>>
  inspectLoginStatuses(): Promise<ShopRemoteResult<Readonly<Record<string, ShopLoginStatus>>>>
  resolveCollectionPrompt(shopIds: readonly string[]): Promise<ShopRemoteResult<string>>
  saveCollectionSchedule(request: SaveCollectionScheduleRequest): Promise<ShopRemoteResult<CollectionScheduleRecord>>
  getChrome(): Promise<ShopRemoteResult<ChromeDetectionResult>>
}

/** Observable page state with no persisted login status. */
export interface ShopManagementPageState {
  readonly shops: readonly ShopRecord[]
  readonly schedule: CollectionScheduleRecord | null
  readonly loginStatuses: Readonly<Record<string, ShopLoginStatus>>
  readonly chrome: ChromeDetectionResult
  readonly status: 'idle' | 'loading' | 'ready' | 'error'
  readonly error?: 'load-failed'
}

const initialPageState: ShopManagementPageState = {
  shops: [],
  schedule: null,
  loginStatuses: {},
  chrome: { installed: false },
  status: 'idle',
}

/**
 * Create one transient page model. Each enter resets login state and reloads all three Remote views.
 * @param remote - Host shop-management methods.
 * @returns the page store and enter action.
 */
export function createShopManagementModel(remote: ShopManagementRemote): {
  readonly store: SnapshotStore<ShopManagementPageState>
  enter(): Promise<void>
} {
  const store = createSnapshotStore<ShopManagementPageState>(initialPageState)
  let revision = 0
  const enter = async (): Promise<void> => {
    const request = ++revision
    store.set({
      ...store.getSnapshot(),
      status: 'loading',
      loginStatuses: {},
    })
    try {
      const [stateResult, loginStatusesResult, chromeResult] = await Promise.all([
        remote.getState(),
        remote.inspectLoginStatuses(),
        remote.getChrome(),
      ])
      if (request !== revision) return
      if (!stateResult.ok || !loginStatusesResult.ok || !chromeResult.ok) throw new Error('shop management remote failed')
      store.set({
        shops: stateResult.value.shops,
        schedule: stateResult.value.schedule,
        loginStatuses: loginStatusesResult.value,
        chrome: chromeResult.value,
        status: 'ready',
      })
    } catch {
      if (request !== revision) return
      store.set({
        ...store.getSnapshot(),
        status: 'error',
        error: 'load-failed',
      })
    }
  }
  return { store, enter }
}
