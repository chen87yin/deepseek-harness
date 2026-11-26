/** Client-safe enterprise account state and Host-only OIDC token records. */
import type { Branded } from '@deepseek-ai/dsh-brand'

/** Globally unique, never-reused enterprise user ID from the OIDC subject. */
export type EnterpriseUserId = Branded<'EnterpriseUserId'>
/** Tenant partition that owns the authenticated account. */
export type TenantId = Branded<'TenantId'>
/** Identity of one local authorization attempt. */
export type SignInAttemptId = Branded<'SignInAttemptId'>

/** Identity of the Desktop or Web client starting one sign-in. */
export interface AccountClientMetadata {
  readonly version: string
  readonly locale: string
  readonly timezoneOffsetSeconds: number
}

/** Public account identity shared by Host and Client. */
export interface EnterpriseIdentity {
  readonly issuer: string
  readonly userId: EnterpriseUserId
  readonly tenantId: TenantId
}

/** Host-only access grant for a same-origin enterprise API request. */
export interface EnterpriseAccessGrant {
  readonly accessToken: string
  readonly accessTokenExpiresAt: number
  readonly userId: EnterpriseUserId
  readonly tenantId: TenantId
}

/** Safe enterprise profile fields. */
export interface EnterpriseProfile {
  readonly identity: EnterpriseIdentity
  readonly displayName: string
  readonly username?: string
  readonly email?: string
  readonly avatarUrl?: string
}

/** One non-secret account-level notice exposed to the Client. */
export interface EnterpriseAccountNotice {
  readonly kind: 'model-gateway-refresh-paused'
  readonly sequence: number
}

/** Public failure classes rendered through Client localization. */
export type EnterpriseAuthErrorCode = 'no-response' | 'network' | 'protocol' | 'expired' | 'storage'

/** One sign-in attempt exposed without PKCE or token material. */
export interface EnterpriseSignInAttempt {
  readonly id: SignInAttemptId
  readonly phase: 'initializing' | 'waiting-browser' | 'exchanging' | 'committing' | 'succeeded' | 'cancelled' | 'expired' | 'failed'
  readonly authorizeUrl?: string
  readonly expiresAt?: number
  readonly errorCode?: EnterpriseAuthErrorCode
}

/** Wire-compatible account state for the native Desktop welcome flow. */
export interface EnterpriseAccountView {
  readonly status: 'signed-out' | 'credential-stored'
  readonly links: { readonly usageUrl: string; readonly topUpUrl: string }
  readonly attempt: EnterpriseSignInAttempt | null
}

/** Ordered account stream update. */
export interface EnterpriseAccountUpdate {
  readonly type: 'snapshot' | 'credentials-changed'
  readonly state: EnterpriseAccountView
}

/** Host-only persisted session. */
export interface PersistedEnterpriseSessionV1 {
  readonly version: 1
  readonly issuer: string
  readonly clientId: string
  readonly userId: EnterpriseUserId
  readonly tenantId: TenantId
  readonly accessToken: string
  readonly refreshToken: string
  readonly accessTokenExpiresAt: number
  readonly scope: readonly string[]
  readonly profile: Omit<EnterpriseProfile, 'identity'>
}
