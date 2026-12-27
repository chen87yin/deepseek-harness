/** Host-only login inspection boundary supplied by the independent login skill integration. */

import type { AccountTypeId, ShopId, ShopLoginStatus, ShopPlatformId } from './types.ts'

export type { ShopLoginStatus }

/** Non-secret inputs used to inspect one configured shop. */
export interface ShopLoginInspectionInput {
  /** Shop identity. */
  readonly shopId: ShopId
  /** Supported platform identity. */
  readonly platformId: ShopPlatformId
  /** Platform account type identity. */
  readonly accountTypeId: AccountTypeId
  /** Platform login account name. */
  readonly loginAccount: string
}

/** Optional provider that checks login state without invoking login. */
export interface ShopLoginInspector {
  /**
   * Inspect one shop's current login state.
   * @param input - non-secret shop identity and platform account.
   * @returns the transient state, or `unavailable` when it cannot be determined.
   */
  inspect(input: ShopLoginInspectionInput): Promise<ShopLoginStatus>
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Optional login-state inspector contributed by the independent login integration. */
    shopLoginInspector?: ShopLoginInspector
  }
}
