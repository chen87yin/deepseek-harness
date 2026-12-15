/** OIDC discovery, PKCE, token, UserInfo, and ID Token validation. */
import { createHash, randomBytes } from 'node:crypto'
import { HarnessError } from '@deepseek-ai/dsh-error'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { z } from 'zod'

const discovery = z.object({
  issuer: z.url(),
  authorization_endpoint: z.url(),
  token_endpoint: z.url(),
  userinfo_endpoint: z.url(),
  jwks_uri: z.url(),
  revocation_endpoint: z.url().optional(),
  response_types_supported: z.array(z.string()),
  grant_types_supported: z.array(z.string()),
  code_challenge_methods_supported: z.array(z.string()),
  token_endpoint_auth_methods_supported: z.array(z.string()).optional(),
  id_token_signing_alg_values_supported: z.array(z.string()),
})

const tokenResponse = z.object({
  access_token: z.string().min(1),
  token_type: z.string().min(1),
  expires_in: z.number().int().positive(),
  refresh_token: z.string().min(1),
  id_token: z.string().min(1),
  scope: z.string().optional(),
})

const refreshResponse = z.object({
  access_token: z.string().min(1),
  token_type: z.string().min(1),
  expires_in: z.number().int().positive(),
  refresh_token: z.string().min(1).optional(),
  id_token: z.string().min(1).optional(),
  scope: z.string().optional(),
})

const userInfo = z.object({
  sub: z.string().min(1),
  tenant_id: z.string().min(1),
  name: z.string().min(1).optional(),
  preferred_username: z.string().min(1).optional(),
  email: z.email().optional(),
  picture: z.url().optional(),
})

/** Validated discovery facts for one issuer. */
export type OidcMetadata = z.infer<typeof discovery>
/** Validated token endpoint response. */
export type OidcTokenResponse = z.infer<typeof tokenResponse>
/** Validated refresh response; rotated refresh and ID Tokens are optional. */
export type OidcRefreshResponse = z.infer<typeof refreshResponse>
/** Validated UserInfo response. */
export type OidcUserInfo = z.infer<typeof userInfo>

/** Typed OIDC failure with a safe public code. */
export class EnterpriseOidcError extends HarnessError {
  declare readonly code: 'no-response' | 'network' | 'protocol' | 'invalid-grant'

  /** @param code - safe failure class. @param message - non-secret diagnostic. @param options - preserved cause. */
  constructor(code: 'no-response' | 'network' | 'protocol' | 'invalid-grant', message: string, options?: ErrorOptions) {
    super(message, code, options)
    this.name = 'EnterpriseOidcError'
  }
}

/** Fetch JSON without redirects and convert transport failures to the owning error. */
async function json(url: string, init: RequestInit, timeoutMs: number): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) })
  } catch (error) {
    if (error instanceof TypeError) throw new EnterpriseOidcError('no-response', 'OIDC request returned no response')
    throw new EnterpriseOidcError('network', 'OIDC request failed')
  }
  if (!response.ok) {
    if (response.status === 400) {
      let failure: unknown
      try {
        failure = await response.json()
      } catch (_invalidErrorBody) {
        // A non-JSON error response has no protocol failure code to classify.
      }
      if (typeof failure === 'object' && failure !== null && 'error' in failure && failure.error === 'invalid_grant') {
        throw new EnterpriseOidcError('invalid-grant', 'OIDC refresh grant was rejected')
      }
    }
    throw new EnterpriseOidcError('network', `OIDC endpoint returned HTTP ${String(response.status)}`)
  }
  try {
    return await response.json()
  } catch (error) {
    throw new EnterpriseOidcError('protocol', 'OIDC response was not JSON', { cause: error })
  }
}

/**
 * Fetch and validate discovery metadata for one exact issuer.
 * @param issuer - exact OIDC issuer origin.
 * @param timeoutMs - request timeout in milliseconds.
 * @returns validated discovery metadata.
 */
export async function discover(issuer: string, timeoutMs: number): Promise<OidcMetadata> {
  const url = new URL('.well-known/openid-configuration', issuer.endsWith('/') ? issuer : `${issuer}/`)
  const value = discovery.parse(await json(url.href, { method: 'GET', headers: { accept: 'application/json' } }, timeoutMs))
  if (value.issuer !== issuer) throw new EnterpriseOidcError('protocol', 'OIDC discovery issuer mismatch')
  if (!value.response_types_supported.includes('code')) throw new EnterpriseOidcError('protocol', 'OIDC authorization code unsupported')
  if (!value.grant_types_supported.includes('authorization_code')) throw new EnterpriseOidcError('protocol', 'OIDC authorization code grant unsupported')
  if (!value.code_challenge_methods_supported.includes('S256')) throw new EnterpriseOidcError('protocol', 'OIDC S256 PKCE unsupported')
  if (!value.id_token_signing_alg_values_supported.includes('RS256')) throw new EnterpriseOidcError('protocol', 'OIDC RS256 ID Token unsupported')
  return value
}

/**
 * Create one PKCE transaction with random state, nonce, verifier, and challenge.
 * @returns one authorization transaction.
 */
export function createPkceTransaction(): {
  readonly state: string
  readonly nonce: string
  readonly verifier: string
  readonly challenge: string
} {
  const state = randomBytes(32).toString('base64url')
  const nonce = randomBytes(32).toString('base64url')
  const verifier = randomBytes(32).toString('base64url')
  return { state, nonce, verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }
}

/**
 * Build an authorization URL for the single public Desktop client.
 * @param metadata - validated discovery metadata.
 * @param input - authorization request values.
 * @returns authorization URL.
 */
export function authorizationUrl(metadata: OidcMetadata, input: {
  readonly clientId: string
  readonly redirectUri: string
  readonly scopes: readonly string[]
  readonly state: string
  readonly nonce: string
  readonly challenge: string
}): string {
  const url = new URL(metadata.authorization_endpoint)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', input.clientId)
  url.searchParams.set('redirect_uri', input.redirectUri)
  url.searchParams.set('scope', input.scopes.join(' '))
  url.searchParams.set('state', input.state)
  url.searchParams.set('nonce', input.nonce)
  url.searchParams.set('code_challenge', input.challenge)
  url.searchParams.set('code_challenge_method', 'S256')
  url.searchParams.set('prompt', 'select_account')
  return url.href
}

/**
 * Exchange one authorization code through the public-client token endpoint.
 * @param metadata - validated discovery metadata.
 * @param input - authorization-code exchange values.
 * @returns validated token response.
 */
export async function exchangeCode(metadata: OidcMetadata, input: {
  readonly clientId: string
  readonly code: string
  readonly verifier: string
  readonly redirectUri: string
  readonly timeoutMs: number
}): Promise<OidcTokenResponse> {
  const body = new URLSearchParams({ grant_type: 'authorization_code', client_id: input.clientId, code: input.code,
    code_verifier: input.verifier, redirect_uri: input.redirectUri })
  const result = tokenResponse.parse(await json(metadata.token_endpoint, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body,
  }, input.timeoutMs))
  if (result.token_type.toLowerCase() !== 'bearer') throw new EnterpriseOidcError('protocol', 'OIDC token type is not Bearer')
  return result
}

/**
 * Refresh one enterprise session through the public-client token endpoint.
 * @param metadata - validated discovery metadata.
 * @param input - refresh grant values.
 * @returns validated refresh response.
 */
export async function refreshAccessToken(metadata: OidcMetadata, input: {
  readonly clientId: string
  readonly refreshToken: string
  readonly timeoutMs: number
}): Promise<OidcRefreshResponse> {
  const body = new URLSearchParams({ grant_type: 'refresh_token', client_id: input.clientId, refresh_token: input.refreshToken })
  const result = refreshResponse.parse(await json(metadata.token_endpoint, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body,
  }, input.timeoutMs))
  if (result.token_type.toLowerCase() !== 'bearer') throw new EnterpriseOidcError('protocol', 'OIDC token type is not Bearer')
  return result
}

/**
 * Validate an ID Token and require the matching nonce, user, and tenant.
 * @param metadata - validated discovery metadata.
 * @param input - ID Token validation values.
 * @returns verified subject and tenant claims.
 */
export async function verifyIdToken(metadata: OidcMetadata, input: {
  readonly issuer: string
  readonly clientId: string
  readonly idToken: string
  readonly nonce?: string
}): Promise<{ readonly sub: string; readonly tenant_id: string }> {
  const keys = createRemoteJWKSet(new URL(metadata.jwks_uri))
  let payload: Record<string, unknown>
  try {
    const verified = await jwtVerify(input.idToken, keys, {
      issuer: input.issuer, audience: input.clientId, algorithms: ['RS256'],
    })
    payload = verified.payload
  } catch (error) {
    throw new EnterpriseOidcError('protocol', 'OIDC ID Token validation failed', { cause: error })
  }
  if (input.nonce !== undefined && payload.nonce !== input.nonce) throw new EnterpriseOidcError('protocol', 'OIDC nonce mismatch')
  if (typeof payload.sub !== 'string' || payload.sub.length === 0) throw new EnterpriseOidcError('protocol', 'OIDC subject missing')
  if (typeof payload.tenant_id !== 'string' || payload.tenant_id.length === 0) throw new EnterpriseOidcError('protocol', 'OIDC tenant missing')
  return { sub: payload.sub, tenant_id: payload.tenant_id }
}

/**
 * Read UserInfo with the access token and require the verified subject and tenant.
 * @param metadata - validated discovery metadata.
 * @param input - UserInfo request values.
 * @returns verified enterprise profile facts.
 */
export async function fetchUserInfo(metadata: OidcMetadata, input: {
  readonly accessToken: string
  readonly expectedSubject: string
  readonly expectedTenant: string
  readonly timeoutMs: number
}): Promise<OidcUserInfo> {
  const value = userInfo.parse(await json(metadata.userinfo_endpoint, {
    method: 'GET', headers: { authorization: `Bearer ${input.accessToken}`, accept: 'application/json' },
  }, input.timeoutMs))
  if (value.sub !== input.expectedSubject || value.tenant_id !== input.expectedTenant) {
    throw new EnterpriseOidcError('protocol', 'OIDC UserInfo subject or tenant mismatch')
  }
  return value
}

/**
 * Revoke one refresh token through the public-client revocation endpoint.
 * @param metadata - validated discovery metadata.
 * @param input - refresh-token revocation values.
 * @returns after local revocation work completes.
 */
export async function revokeRefreshToken(metadata: OidcMetadata, input: {
  readonly clientId: string
  readonly refreshToken: string
  readonly timeoutMs: number
}): Promise<void> {
  if (metadata.revocation_endpoint === undefined) return
  await json(metadata.revocation_endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token: input.refreshToken, token_type_hint: 'refresh_token', client_id: input.clientId }),
  }, input.timeoutMs)
}
