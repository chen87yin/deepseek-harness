/** Client-side enterprise account state shared by the sidebar launcher. */
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { EnterpriseAccountNotice, EnterpriseProfile } from '@deepseek-ai/dsh-enterprise-account/types'

/** Render state for the authenticated enterprise account. */
export type EnterpriseAccountUiState =
  | { readonly phase: 'loading'; readonly profile: null }
  | { readonly phase: 'signed-out'; readonly profile: null }
  | { readonly phase: 'failed'; readonly profile: null }
  | { readonly phase: 'ready'; readonly profile: EnterpriseProfile }

/** Structural result returned by the enterprise account profile Remote. */
type ProfileRead =
  | { readonly ok: true; readonly value: EnterpriseProfile | null }
  | { readonly ok: false }

/** Structural result returned by the enterprise account notice Remote. */
type NoticeRead =
  | { readonly ok: true; readonly value: EnterpriseAccountNotice | null }
  | { readonly ok: false }

const LOADING: EnterpriseAccountUiState = { phase: 'loading', profile: null }

/** Account state source and refresh operations owned by one Client plugin lifetime. */
export interface EnterpriseAccountUi {
  readonly account: HostObservable<EnterpriseAccountUiState>
  readonly notice: HostObservable<EnterpriseAccountNotice | null>
  readonly refresh: () => Promise<void>
  readonly clear: () => void
  readonly dispose: () => void
}

/**
 * Create the launcher's stable external store over the profile Remote.
 * @param readProfile - reads the current enterprise profile.
 * @param readNotice - reads the current non-secret account notice.
 * @returns account source and lifecycle operations.
 */
export function createEnterpriseAccountUi(
  readProfile: () => Promise<ProfileRead>,
  readNotice: () => Promise<NoticeRead> = () => Promise.resolve({ ok: true, value: null }),
): EnterpriseAccountUi {
  let snapshot: EnterpriseAccountUiState = LOADING
  let noticeSnapshot: EnterpriseAccountNotice | null = null
  let active = true
  let reading: Promise<void> | undefined
  const listeners = new Set<() => void>()
  const noticeListeners = new Set<() => void>()
  const publish = (value: EnterpriseAccountUiState): void => {
    if (!active || value === snapshot) return
    snapshot = value
    for (const listener of listeners) listener()
  }
  const publishNotice = (value: EnterpriseAccountNotice | null): void => {
    if (!active || value?.sequence === noticeSnapshot?.sequence) return
    noticeSnapshot = value
    for (const listener of noticeListeners) listener()
  }
  const refresh = (): Promise<void> => {
    reading ??= (async () => {
      try {
        const noticeReading = readNotice().catch(() => undefined)
        const result = await readProfile()
        const notice = await noticeReading
        if (!active) return
        if (notice?.ok === true) publishNotice(notice.value)
        if (!result.ok) {
          if (snapshot.phase !== 'ready') publish({ phase: 'failed', profile: null })
          return
        }
        publish(result.value === null
          ? { phase: 'signed-out', profile: null }
          : { phase: 'ready', profile: result.value })
      } catch (error) {
        console.warn('[enterprise-account-ui] profile refresh failed', error)
        if (active && snapshot.phase !== 'ready') publish({ phase: 'failed', profile: null })
      }
    })().finally(() => { reading = undefined })
    return reading
  }
  const account: HostObservable<EnterpriseAccountUiState> = {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
  const notice: HostObservable<EnterpriseAccountNotice | null> = {
    getSnapshot: () => noticeSnapshot,
    subscribe: (listener) => {
      noticeListeners.add(listener)
      return () => { noticeListeners.delete(listener) }
    },
  }
  return {
    account,
    notice,
    refresh,
    clear: () => {
      publish({ phase: 'signed-out', profile: null })
      publishNotice(null)
    },
    dispose: () => {
      active = false
      listeners.clear()
      noticeListeners.clear()
    },
  }
}
