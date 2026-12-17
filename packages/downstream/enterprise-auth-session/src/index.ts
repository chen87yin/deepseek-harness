/** Shared validation and account-scope derivation for persisted enterprise sessions. */
import { createHash } from 'node:crypto'
import { z } from 'zod'

/** Validated stored session fields used by the account service and pre-boot profile resolution. */
export interface StoredEnterpriseSession {
  /** Stored session format version. */
  readonly version: 1
  /** Normalized OIDC issuer that issued the session. */
  readonly issuer: string
  /** Public OIDC client ID that stored the session. */
  readonly clientId: string
  /** OIDC subject used as the account business identifier. */
  readonly userId: string
  /** Tenant partition that owns the account. */
  readonly tenantId: string
  /** OIDC access token used by Host-only enterprise integrations. */
  readonly accessToken: string
  /** OIDC refresh token retained for Host-only renewal. */
  readonly refreshToken: string
  /** Epoch milliseconds after which the access token should be renewed. */
  readonly accessTokenExpiresAt: number
  /** Scopes granted to the session. */
  readonly scope: readonly string[]
  /** Public profile fields safe for account presentation. */
  readonly profile: {
    /** Display name shown in account surfaces. */
    readonly displayName: string
    /** Preferred username supplied by UserInfo. */
    readonly username?: string
    /** Email address supplied by UserInfo. */
    readonly email?: string
    /** Avatar URL supplied by UserInfo. */
    readonly avatarUrl?: string
  }
}

const sessionSchema = z.object({
  version: z.literal(1),
  issuer: z.string(),
  clientId: z.string(),
  userId: z.string(),
  tenantId: z.string(),
  accessToken: z.string(),
  refreshToken: z.string(),
  accessTokenExpiresAt: z.number(),
  scope: z.array(z.string()),
  profile: z.object({
    displayName: z.string(),
    username: z.string().optional(),
    email: z.string().optional(),
    avatarUrl: z.string().optional(),
  }),
})

/**
 * Normalize an OIDC issuer consistently for persistence, matching, and scope hashing.
 * @param issuer - configured issuer URL.
 * @returns the URL without trailing slashes.
 */
export function normalizeEnterpriseIssuer(issuer: string | URL): string {
  return new URL(issuer).href.replace(/\/+$/u, '')
}

function parseEnterpriseSessionRecord(record: unknown): StoredEnterpriseSession {
  if (typeof record !== 'object' || record === null || Array.isArray(record)
    || !('kind' in record) || record.kind !== 'grant' || !('payload' in record)) {
    throw /* plain-error: Persisted enterprise grants are validated at the credential boundary. */ new Error('enterprise-account: invalid credential record')
  }
  const parsed = sessionSchema.safeParse(record.payload)
  if (!parsed.success) {
    throw /* plain-error: Persisted enterprise sessions are validated at the credential boundary. */ new Error('enterprise-account: invalid session payload')
  }
  const { profile } = parsed.data
  return {
    version: 1,
    issuer: parsed.data.issuer,
    clientId: parsed.data.clientId,
    userId: parsed.data.userId,
    tenantId: parsed.data.tenantId,
    accessToken: parsed.data.accessToken,
    refreshToken: parsed.data.refreshToken,
    accessTokenExpiresAt: parsed.data.accessTokenExpiresAt,
    scope: parsed.data.scope,
    profile: {
      displayName: profile.displayName,
      ...(profile.username === undefined ? {} : { username: profile.username }),
      ...(profile.email === undefined ? {} : { email: profile.email }),
      ...(profile.avatarUrl === undefined ? {} : { avatarUrl: profile.avatarUrl }),
    },
  }
}

/**
 * Return a stored enterprise session only when it belongs to the configured issuer and client.
 * @param record - stored credential record, or undefined while signed out.
 * @param issuer - configured enterprise OIDC issuer.
 * @param clientId - configured enterprise OIDC client ID.
 * @returns the validated matching session, or null while signed out or when another client stored the grant.
 * @throws Error when a stored record is not a valid enterprise grant.
 */
export function matchingEnterpriseSession(
  record: unknown,
  issuer: string,
  clientId: string,
): StoredEnterpriseSession | null {
  if (record === undefined) return null
  const session = parseEnterpriseSessionRecord(record)
  return session.issuer === normalizeEnterpriseIssuer(issuer) && session.clientId === clientId ? session : null
}

/**
 * Derive the local account scope from a stored enterprise grant that matches the current configuration.
 * @param record - stored credential record, or undefined while signed out.
 * @param issuer - configured enterprise OIDC issuer.
 * @param clientId - configured enterprise OIDC client ID.
 * @returns the account scope, or null while signed out or when the grant belongs to another client.
 * @throws Error when a stored record is not a valid enterprise grant.
 */
export function enterpriseAccountScopeFromRecord(
  record: unknown,
  issuer: string,
  clientId: string,
): string | null {
  const session = matchingEnterpriseSession(record, issuer, clientId)
  if (session === null) return null
  return createHash('sha256').update(`${session.issuer}\0${session.userId}`).digest('hex')
}
