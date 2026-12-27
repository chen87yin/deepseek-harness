/** Transient Settings page model over the Host shop-management Remote. */

import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'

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
  getState(): Promise<ShopManagementState>
  saveShop(request: ShopSaveRequest): Promise<ShopRecord>
  deleteShop(id: string): Promise<void>
  inspectLoginStatuses(): Promise<Readonly<Record<string, ShopLoginStatus>>>
  resolveCollectionPrompt(shopIds: readonly string[]): Promise<string>
  saveCollectionSchedule(request: SaveCollectionScheduleRequest): Promise<CollectionScheduleRecord>
  getChrome(): Promise<ChromeDetectionResult>
}

/** Observable page state with no persisted login status. */
export interface ShopManagementPageState {
  readonly shops: readonly ShopRecord[]
  readonly schedule: CollectionScheduleRecord | null
  readonly loginStatuses: Readonly<Record<string, ShopLoginStatus>>
  readonly chrome: ChromeDetectionResult
  readonly status: 'idle' | 'loading' | 'ready' | 'error'
  readonly error?: string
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
      const [state, loginStatuses, chrome] = await Promise.all([
        remote.getState(),
        remote.inspectLoginStatuses(),
        remote.getChrome(),
      ])
      if (request !== revision) return
      store.set({
        shops: state.shops,
        schedule: state.schedule,
        loginStatuses,
        chrome,
        status: 'ready',
      })
    } catch (error) {
      if (request !== revision) return
      store.set({
        ...store.getSnapshot(),
        status: 'error',
        error: error instanceof Error ? error.message : 'Failed to load shop configuration',
      })
    }
  }
  return { store, enter }
}
