/** Owner-scoped credential record helpers for configured shop passwords. */

import { credentialKey } from '@deepseek-ai/dsh-credentials'
import type { CredentialRecord } from '@deepseek-ai/dsh-credentials'
import type { ShopId } from './types.ts'

const SHOP_PASSWORD_VERSION = 1

/** Owner-scoped credential address for one shop. */
export function shopPasswordKey(shopId: ShopId): ReturnType<typeof credentialKey> {
  return credentialKey('shop-management', shopId)
}

/** Owner-defined credential payload for one shop password. */
export interface ShopPasswordPayload {
  /** Discriminated local payload version. */
  readonly version: typeof SHOP_PASSWORD_VERSION
  /** The non-empty platform login password. */
  readonly password: string
}

/**
 * Build one shop-password credential record.
 * @param password - validated non-empty password.
 * @returns the durable grant record.
 */
export function shopPasswordRecord(password: string): CredentialRecord {
  return {
    kind: 'grant',
    payload: { version: SHOP_PASSWORD_VERSION, password } satisfies ShopPasswordPayload,
  }
}

/**
 * Read a stored shop password from its credential record.
 * @param record - current record, or undefined while none exists.
 * @returns the validated password, or undefined while no password is stored.
 */
export function parseShopPassword(record: CredentialRecord | undefined): string | undefined {
  if (record === undefined) return undefined
  if (record.kind !== 'grant') {
    throw new Error('shop-management: stored shop credential has an unsupported kind')
  }
  const payload = record.payload
  if (typeof payload !== 'object' || payload === null) {
    throw new Error('shop-management: stored shop password payload is invalid')
  }
  const value = payload as Record<string, unknown>
  if (value.version !== SHOP_PASSWORD_VERSION
    || typeof value.password !== 'string'
    || value.password.length === 0) {
    throw new Error('shop-management: stored shop password payload is invalid')
  }
  return value.password
}
