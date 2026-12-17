/** Enterprise OIDC account service compatible with the Desktop welcome flow. */
import { createHash, randomUUID } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import Schema from '@deepseek-ai/schemastery'
import { credentialKey, type CredentialRecord } from '@deepseek-ai/dsh-credentials'
import { z } from 'zod'
import type { AuthorizationSession } from '@deepseek-ai/dsh-authorization'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { authorizationUrl, createPkceTransaction, discover, EnterpriseOidcError, exchangeCode, fetchUserInfo, refreshAccessToken, revokeRefreshToken, verifyIdToken, type OidcMetadata } from './oidc.ts'
import type { AccountClientMetadata, EnterpriseAccessGrant, EnterpriseAccountNotice, EnterpriseAccountUpdate, EnterpriseAccountView, EnterpriseIdentity, EnterpriseProfile, EnterpriseSignInAttempt, EnterpriseUserId, PersistedEnterpriseSessionV1, SignInAttemptId, TenantId } from './types.ts'

export type * from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context { enterpriseAccount: EnterpriseAccount }
  interface Events {
    /** Local enterprise session ended after explicit sign-out or a definitive rejection. @mode emit */
    'enterprise-account/signed-out'(): void
    /** The stored enterprise access grant or public identity changed. @mode emit */
    'enterprise-account/credentials-changed'(): void
    /** The stored enterprise session can no longer be refreshed. @mode emit */
    'enterprise-account/session-expired'(): void
  }
}

const KEY = credentialKey('enterprise-account', 'session')

/** Deployment-specific enterprise OIDC settings. */
export interface Config {
  /** Exact OIDC issuer origin used for discovery and token validation. */
  issuer: string
  /** Public Desktop OIDC client identifier. */
  clientId?: string
  /** OIDC scopes requested during interactive authorization. */
  scopes?: string[]
  /** Delay before one retry of a transient token-refresh failure. */
  refreshRetryDelayMs?: number
  /** Deadline for each OIDC HTTP request. */
  requestTimeoutMs?: number
  /** Deadline for one complete interactive authorization attempt. */
  attemptTimeoutMs?: number
}

const Config = Schema.object({
  issuer: Schema.string().required(),
  clientId: Schema.string().default('dsh-desktop'),
  scopes: Schema.array(Schema.string()).default(['openid', 'profile', 'email', 'offline_access']),
  refreshRetryDelayMs: Schema.number().step(1).min(1).max(60 * 60 * 1_000).default(60_000),
  requestTimeoutMs: Schema.number().min(1).max(120_000).default(30_000),
  attemptTimeoutMs: Schema.number().min(1).max(3_600_000).default(600_000),
})

interface Attempt {
  readonly id: SignInAttemptId
  readonly controller: AbortController
  done: Promise<void>
  readonly state: { view: EnterpriseSignInAttempt }
}

function parseSession(value: unknown): PersistedEnterpriseSessionV1 | undefined {
  const parsed = z.object({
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
  }).safeParse(value)
  if (!parsed.success) return undefined
  const { profile } = parsed.data
  return {
    version: 1,
    issuer: parsed.data.issuer,
    clientId: parsed.data.clientId,
    userId: parsed.data.userId as EnterpriseUserId,
    tenantId: parsed.data.tenantId as TenantId,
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

function normalizeIssuer(issuer: string | URL): string {
  return new URL(issuer).href.replace(/\/+$/u, '')
}

function parseStoredSession(record: CredentialRecord): PersistedEnterpriseSessionV1 {
  if (record.kind !== 'grant') throw /* plain-error: Corrupt persisted grant is a storage invariant failure. */ new Error('enterprise-account: invalid credential record')
  const session = parseSession(record.payload)
  if (session === undefined) throw /* plain-error: Corrupt persisted session is a storage invariant failure. */ new Error('enterprise-account: invalid session payload')
  return session
}

function matchingStoredSession(
  record: CredentialRecord | undefined,
  issuer: string,
  clientId: string,
): PersistedEnterpriseSessionV1 | null {
  if (record === undefined) return null
  const session = parseStoredSession(record)
  return session.issuer === normalizeIssuer(issuer) && session.clientId === clientId ? session : null
}

/**
 * Derive the local account scope when a stored enterprise grant matches the configured client.
 * @param record - stored credential record, or undefined while signed out.
 * @param issuer - configured enterprise OIDC issuer.
 * @param clientId - configured enterprise OIDC client ID.
 * @returns the account scope, or null while signed out or when the grant belongs to another client.
 * @throws Error when a stored record is not a valid enterprise grant.
 */
export function enterpriseAccountScopeFromRecord(
  record: CredentialRecord | undefined,
  issuer: string,
  clientId: string,
): string | null {
  const session = matchingStoredSession(record, issuer, clientId)
  if (session === null) return null
  return createHash('sha256').update(`${session.issuer}\0${session.userId}`).digest('hex')
}

/** Enterprise account lifecycle and safe Remote state. */
export class EnterpriseAccount extends TypertRemoteService {
  static inject = ['credentials', 'authorization']
  static Config = Config
  private readonly issuer: string
  private readonly issuerOrigin: string
  private readonly clientId: string
  private readonly scopes: readonly string[]
  private readonly refreshRetryDelayMs: number
  private readonly requestTimeoutMs: number
  private readonly attemptTimeoutMs: number
  private disposed = false
  private attempt: Attempt | undefined
  private readonly changeListeners = new Set<() => void>()
  private readonly expiryListeners = new Set<() => void>()
  private refreshing: Promise<PersistedEnterpriseSessionV1 | undefined> | undefined
  private refreshRetryTimer: ReturnType<typeof setTimeout> | undefined
  private refreshRetryDueAt: number | undefined
  private consecutiveRefreshFailures = 0
  private accountNotice: EnterpriseAccountNotice | null = null
  private noticeSequence = 0

  /** @param ctx - Host scope with credentials and authorization. @param config - OIDC deployment settings. */
  constructor(ctx: Context, config: Config) {
    super(ctx, 'enterpriseAccount')
    const resolved = Config(config) as Required<Config>
    const issuer = new URL(resolved.issuer)
    this.issuer = normalizeIssuer(issuer)
    this.issuerOrigin = issuer.origin
    this.clientId = resolved.clientId
    this.scopes = resolved.scopes
    this.refreshRetryDelayMs = resolved.refreshRetryDelayMs
    this.requestTimeoutMs = resolved.requestTimeoutMs
    this.attemptTimeoutMs = resolved.attemptTimeoutMs
    ctx.authorization.registerFlow({
      key: KEY, label: 'Enterprise account', methods: [{ id: 'browser', label: 'Enterprise account' }],
      run: session => this.run(session),
    })
    ctx.effect(() => () => {
      this.disposed = true
      this.attempt?.controller.abort()
      this.changeListeners.clear()
      this.expiryListeners.clear()
      this.clearRefreshRetry()
    }, 'enterprise-account: lifetime')
  }

  /**
   * Read the current safe account state.
   * @returns current safe account state.
   */
  @Remote
  async getState(): Promise<EnterpriseAccountView> {
    let session: PersistedEnterpriseSessionV1 | undefined
    try {
      session = await this.loadSession()
    } catch (error) {
      console.error('[enterprise-account] state read failed', error)
      throw error
    }
    // The native welcome compatibility surface requires browser links but never renders them
    // for enterprise accounts. Keep the value HTTPS-only without weakening Desktop URL validation.
    const linksOrigin = this.issuer.startsWith('https://') ? this.issuer : 'https://enterprise-account.invalid/'
    return {
      status: session === undefined ? 'signed-out' : 'credential-stored',
      links: { usageUrl: linksOrigin, topUpUrl: linksOrigin },
      attempt: this.attempt?.state.view ?? null,
    }
  }

  /**
   * Read the authenticated account's local storage scope.
   * @returns stable local storage scope for the authenticated issuer and user, or null when signed out.
   */
  @Remote
  async getAccountScope(): Promise<string | null> {
    const record = await this.ctx.credentials.readRecord(KEY)
    return enterpriseAccountScopeFromRecord(record, this.issuer, this.clientId)
  }

  /**
   * Read the current enterprise profile.
   * @returns the authenticated enterprise profile, or null while signed out.
   */
  @Remote
  async getProfile(): Promise<EnterpriseProfile | null> {
    const session = await this.readSession()
    if (session === undefined) return null
    return {
      identity: { issuer: session.issuer, userId: session.userId, tenantId: session.tenantId },
      ...session.profile,
    }
  }

  /**
   * Read the current non-secret account notice.
   * @returns the current notice, or null while signed out or without one.
   */
  @Remote
  async getNotice(): Promise<EnterpriseAccountNotice | null> {
    const record = await this.ctx.credentials.readRecord(KEY)
    return record === undefined ? null : this.accountNotice
  }

  /**
   * Publish or clear one non-secret account notice.
   * @param notice - notice fields without sequence, or null to clear.
   */
  setAccountNotice(notice: Omit<EnterpriseAccountNotice, 'sequence'> | null): void {
    if (notice === null) {
      if (this.accountNotice === null) return
      this.accountNotice = null
      this.changed()
      return
    }
    if (this.accountNotice?.kind === notice.kind) return
    this.accountNotice = { ...notice, sequence: ++this.noticeSequence }
    this.changed()
  }

  /**
   * Resolve the Host-only access grant for a request to the exact issuer origin.
   * @param origin - intended HTTP API origin.
   * @returns the access grant, or undefined for another origin or a signed-out account.
   * @throws {@link EnterpriseOidcError} when an expiring grant cannot be renewed temporarily.
   */
  async resolveAccessTokenForOrigin(origin: string): Promise<EnterpriseAccessGrant | undefined> {
    let requested: URL
    try {
      requested = new URL(origin)
    } catch {
      return undefined
    }
    if (requested.origin !== this.issuerOrigin) return undefined
    const session = await this.loadSession(false)
    if (session === undefined || session.accessTokenExpiresAt <= Date.now()) return undefined
    return {
      accessToken: session.accessToken,
      accessTokenExpiresAt: session.accessTokenExpiresAt,
      userId: session.userId,
      tenantId: session.tenantId,
    }
  }

  /**
   * Renew the current enterprise session for a request to the exact issuer origin.
   * Transient renewal failures reject; only no session or definitive rejection resolves to undefined.
   * @param origin - intended HTTP API origin.
   * @returns the renewed access grant for that origin.
   */
  async renewAccessTokenForOrigin(origin: string): Promise<EnterpriseAccessGrant | undefined> {
    let requested: URL
    try {
      requested = new URL(origin)
    } catch {
      return undefined
    }
    if (requested.origin !== this.issuerOrigin) return undefined
    const session = await this.readSession()
    if (session === undefined) return undefined
    const renewed = await this.refreshSession(session)
    if (renewed === undefined) return undefined
    return {
      accessToken: renewed.accessToken,
      accessTokenExpiresAt: renewed.accessTokenExpiresAt,
      userId: renewed.userId,
      tenantId: renewed.tenantId,
    }
  }

  /**
   * Start or join one browser authorization attempt.
   * @param client - caller metadata accepted for Desktop wire compatibility.
   * @param callbackOrigin - browser-accessible loopback origin.
   * @param loginSource - initiating UI accepted for Desktop wire compatibility.
   * @returns state after creating the attempt.
   */
  @Remote
  async startSignIn(client: AccountClientMetadata, callbackOrigin: string, loginSource: 'web' | 'desktop'): Promise<EnterpriseAccountView> {
    void client
    void loginSource
    const origin = new URL(callbackOrigin)
    if (origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1') throw /* plain-error: Non-loopback callback violates the Desktop login protocol. */ new Error('enterprise-account: callback must be loopback HTTP')
    if (this.attempt !== undefined && !['succeeded', 'cancelled', 'expired', 'failed'].includes(this.attempt.state.view.phase)) return this.getState()
    const controller = new AbortController()
    const state = { view: { id: randomUUID() as SignInAttemptId, phase: 'initializing' as const } }
    const attempt: Attempt = { id: state.view.id, controller, state, done: Promise.resolve() }
    this.attempt = attempt
    attempt.done = this.ctx.authorization.begin({ key: KEY, signal: controller.signal,
      interaction: { notify: () => undefined, prompt: () => Promise.reject(/* plain-error: Enterprise OIDC does not use interactive authorization prompts. */ new Error('enterprise-account: prompts unsupported')) },
    }).then((outcome) => {
      this.update(attempt, { phase: outcome.status === 'authorized' ? 'succeeded' : 'cancelled' })
    }).catch((error: unknown) => {
      console.error('[enterprise-account] sign-in failed', error)
      this.update(attempt, { phase: error instanceof Error && error.message.includes('expired') ? 'expired' : 'failed', errorCode: 'protocol' })
    }).finally(() => { this.changed() })
    this.changed()
    return this.getState()
  }

  /**
   * Cancel one local attempt.
   * @param attemptId - attempt identity.
   * @returns state after cancellation settles.
   */
  @Remote
  async cancelSignIn(attemptId: SignInAttemptId): Promise<EnterpriseAccountView> {
    const attempt = this.attempt
    if (attempt?.id === attemptId) {
      attempt.controller.abort()
      this.ctx.authorization.cancel(KEY)
      await attempt.done
    }
    return this.getState()
  }

  /**
   * Remove the local session and revoke its refresh token best-effort.
   * @param client - caller metadata accepted for Desktop wire compatibility.
   * @returns signed-out state.
   */
  @Remote
  async signOut(client?: AccountClientMetadata): Promise<EnterpriseAccountView> {
    void client
    const attempt = this.attempt
    if (attempt !== undefined) {
      attempt.controller.abort()
      this.ctx.authorization.cancel(KEY)
      await attempt.done
      this.attempt = undefined
    }
    const record = await this.ctx.credentials.readRecord(KEY)
    await this.ctx.credentials.deleteRecord(KEY)
    if (record?.kind === 'grant') {
      const session = parseSession(record.payload)
      if (session !== undefined) {
        void discover(this.issuer, this.requestTimeoutMs)
          .then(metadata => revokeRefreshToken(metadata, {
            clientId: this.clientId, refreshToken: session.refreshToken, timeoutMs: this.requestTimeoutMs,
          }))
          .catch((_revocationFailed: unknown) => {
            // Local deletion is authoritative; remote revocation is best-effort.
          })
      }
    }
    this.clearRefreshRetry()
    this.consecutiveRefreshFailures = 0
    this.accountNotice = null
    this.ctx.emit('enterprise-account/signed-out')
    this.changed()
    return this.getState()
  }

  /**
   * Stream account updates.
   * @param signal - subscription lifetime.
   * @returns initial and subsequent states.
   */
  @Remote({ name: 'watch', mode: 'stream' })
  async *watch(signal: AbortSignal): AsyncIterable<EnterpriseAccountUpdate> {
    let pending = true
    let wake: (() => void) | undefined
    const listener = (): void => { pending = true; wake?.() }
    const abort = (): void => { wake?.() }
    this.changeListeners.add(listener)
    signal.addEventListener('abort', abort, { once: true })
    try {
      while (!signal.aborted && !this.disposed) {
        if (pending) {
          pending = false
          yield { type: 'snapshot', state: await this.getState() }
          continue
        }
        await new Promise<void>((resolve) => { wake = resolve })
        wake = undefined
      }
    } finally {
      this.changeListeners.delete(listener)
      signal.removeEventListener('abort', abort)
      wake = undefined
    }
  }

  /**
   * Stream definitive enterprise-session expiry without replay.
   * @param signal - subscription lifetime.
   * @returns expiry notifications observed after subscription.
   */
  @Remote({ name: 'watchExpiry', mode: 'stream' })
  async *watchExpiry(signal: AbortSignal): AsyncIterable<'session-expired'> {
    let pending = 0
    let wake: (() => void) | undefined
    const listener = (): void => { pending++; wake?.() }
    const abort = (): void => { wake?.() }
    this.expiryListeners.add(listener)
    signal.addEventListener('abort', abort, { once: true })
    try {
      while (!signal.aborted && !this.disposed) {
        if (pending > 0) { pending--; yield 'session-expired'; continue }
        await new Promise<void>((resolve) => { wake = resolve })
        wake = undefined
      }
    } finally {
      this.expiryListeners.delete(listener)
      signal.removeEventListener('abort', abort)
      wake = undefined
    }
  }

  private async loadSession(allowStaleOnTransientFailure = true): Promise<PersistedEnterpriseSessionV1 | undefined> {
    const session = await this.readSession()
    if (session === undefined) return undefined
    if (session.accessTokenExpiresAt > Date.now() + 30_000) return session
    try {
      return await this.refreshSession(session)
    } catch (error) {
      if (!allowStaleOnTransientFailure) throw error
      console.warn('[enterprise-account] refresh deferred', error)
      return session
    }
  }

  private async readSession(): Promise<PersistedEnterpriseSessionV1 | undefined> {
    const record = await this.ctx.credentials.readRecord(KEY)
    return matchingStoredSession(record, this.issuer, this.clientId) ?? undefined
  }

  private async refreshSession(session: PersistedEnterpriseSessionV1): Promise<PersistedEnterpriseSessionV1 | undefined> {
    this.refreshing ??= this.runSessionRefresh(session).finally(() => { this.refreshing = undefined })
    return this.refreshing
  }

  private async runSessionRefresh(session: PersistedEnterpriseSessionV1): Promise<PersistedEnterpriseSessionV1 | undefined> {
    if (this.refreshRetryDueAt !== undefined && Date.now() < this.refreshRetryDueAt) {
      throw new EnterpriseOidcError('network', 'OIDC refresh retry is scheduled')
    }
    this.clearRefreshRetry()
    try {
      const next = await this.performSessionRefresh(session)
      this.consecutiveRefreshFailures = 0
      return next
    } catch (error) {
      this.consecutiveRefreshFailures++
      if (this.consecutiveRefreshFailures >= 2) {
        await this.expireSession()
        return undefined
      }
      this.scheduleRefreshRetry()
      throw error
    }
  }

  private async performSessionRefresh(session: PersistedEnterpriseSessionV1): Promise<PersistedEnterpriseSessionV1 | undefined> {
    try {
      const metadata = await discover(this.issuer, this.requestTimeoutMs)
      const tokens = await refreshAccessToken(metadata, {
        clientId: this.clientId, refreshToken: session.refreshToken, timeoutMs: this.requestTimeoutMs,
      })
      if (tokens.id_token !== undefined) {
        const claims = await verifyIdToken(metadata, { issuer: this.issuer, clientId: this.clientId, idToken: tokens.id_token })
        if (claims.sub !== session.userId || claims.tenant_id !== session.tenantId) {
          await this.expireSession()
          return undefined
        }
      }
      const next: PersistedEnterpriseSessionV1 = {
        ...session,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token ?? session.refreshToken,
        accessTokenExpiresAt: Date.now() + tokens.expires_in * 1000,
        ...(tokens.scope === undefined ? {} : { scope: tokens.scope.split(' ') }),
      }
      await this.ctx.credentials.modifyRecord(KEY, () => Promise.resolve({ kind: 'grant', payload: next }))
      this.ctx.emit('enterprise-account/credentials-changed')
      this.changed()
      return next
    } catch (error) {
      if (error instanceof EnterpriseOidcError && error.code === 'invalid-grant') {
        await this.expireSession()
        return undefined
      }
      throw error
    }
  }

  private async expireSession(): Promise<undefined> {
    this.clearRefreshRetry()
    this.consecutiveRefreshFailures = 0
    this.accountNotice = null
    await this.ctx.credentials.deleteRecord(KEY)
    this.ctx.emit('enterprise-account/session-expired')
    this.expiryChanged()
    return undefined
  }

  private scheduleRefreshRetry(): void {
    this.clearRefreshRetry()
    const delay = this.refreshRetryDelayMs
    this.refreshRetryDueAt = Date.now() + delay
    this.refreshRetryTimer = setTimeout(() => {
      this.refreshRetryTimer = undefined
      void this.retryScheduledRefresh()
    }, delay)
    this.refreshRetryTimer.unref()
  }

  private async retryScheduledRefresh(): Promise<void> {
    const session = await this.readSession()
    if (session === undefined || this.disposed) return
    try {
      await this.refreshSession(session)
    } catch (error) {
      console.warn('[enterprise-account] scheduled refresh failed', error)
    }
  }

  private clearRefreshRetry(): void {
    if (this.refreshRetryTimer !== undefined) clearTimeout(this.refreshRetryTimer)
    this.refreshRetryTimer = undefined
    this.refreshRetryDueAt = undefined
  }

  private async run(session: AuthorizationSession): Promise<void> {
    const attempt = this.attempt
    if (attempt === undefined) throw /* plain-error: Login run is only started after an attempt is installed. */ new Error('enterprise-account: missing attempt')
    const webServer = this.ctx.get('webServer')
    if (webServer === undefined) throw /* plain-error: Login attempt settlement maps this failure to the public failed phase. */ new Error('enterprise-account: web server unavailable')
    const origin = new URL(webServer.getOrigin())
    const redirectUri = new URL('/oauth/callback', origin).href
    const pkce = createPkceTransaction()
    const metadata: OidcMetadata = await discover(this.issuer, this.requestTimeoutMs)
    const code = Promise.withResolvers<string>()
    const dispose = this.ctx.on('webserver/request', async (request, response, next) => {
      const url = new URL(request.url ?? '/', origin)
      if (request.method !== 'GET' || url.origin !== origin.origin || url.pathname !== '/oauth/callback') { await next(); return }
      if (url.searchParams.getAll('state').length !== 1 || url.searchParams.getAll('state')[0] !== pkce.state
        || url.searchParams.getAll('code').length !== 1) {
        response.writeHead(400, { 'cache-control': 'no-store' }).end()
        return
      }
      response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }).end('Authentication complete. Return to DSH.')
      code.resolve(url.searchParams.get('code') ?? '')
    })
    try {
      const url = authorizationUrl(metadata, { clientId: this.clientId, redirectUri, scopes: this.scopes,
        state: pkce.state, nonce: pkce.nonce, challenge: pkce.challenge })
      this.update(attempt, { phase: 'waiting-browser', authorizeUrl: url, expiresAt: Date.now() + this.attemptTimeoutMs })
      const received = await Promise.race([code.promise,
        new Promise<never>((_, reject) => setTimeout(() => { reject(/* plain-error: Attempt timeout is caught and mapped to the expired login phase. */ new Error('enterprise-account: expired')) }, this.attemptTimeoutMs))])
      attempt.controller.signal.throwIfAborted()
      this.update(attempt, { phase: 'exchanging' })
      const tokens = await exchangeCode(metadata, {
        clientId: this.clientId, code: received, verifier: pkce.verifier, redirectUri, timeoutMs: this.requestTimeoutMs,
      })
      const claims = await verifyIdToken(metadata, {
        issuer: this.issuer, clientId: this.clientId, idToken: tokens.id_token, nonce: pkce.nonce,
      })
      const info = await fetchUserInfo(metadata, {
        accessToken: tokens.access_token, expectedSubject: claims.sub,
        expectedTenant: claims.tenant_id, timeoutMs: this.requestTimeoutMs,
      })
      const identity: EnterpriseIdentity = {
        issuer: this.issuer, userId: claims.sub as EnterpriseUserId, tenantId: claims.tenant_id as TenantId,
      }
      const profile: Omit<EnterpriseProfile, 'identity'> = {
        displayName: info.name ?? info.preferred_username ?? info.email ?? claims.sub,
        ...(info.preferred_username === undefined ? {} : { username: info.preferred_username }),
        ...(info.email === undefined ? {} : { email: info.email }),
        ...(info.picture === undefined ? {} : { avatarUrl: info.picture }),
      }
      this.update(attempt, { phase: 'committing' })
      await session.commit({ kind: 'grant', payload: {
        version: 1, issuer: this.issuer, clientId: this.clientId, userId: identity.userId, tenantId: identity.tenantId,
        accessToken: tokens.access_token, refreshToken: tokens.refresh_token,
        accessTokenExpiresAt: Date.now() + tokens.expires_in * 1000, scope: tokens.scope?.split(' ') ?? this.scopes, profile,
      } satisfies PersistedEnterpriseSessionV1 })
      this.clearRefreshRetry()
      this.consecutiveRefreshFailures = 0
      this.accountNotice = null
      this.ctx.emit('enterprise-account/credentials-changed')
    } finally {
      dispose()
    }
  }

  private update(attempt: Attempt, value: Partial<EnterpriseSignInAttempt>): void {
    attempt.state.view = { ...attempt.state.view, ...value }
    this.changed()
  }

  private changed(): void {
    for (const listener of this.changeListeners) listener()
  }

  private expiryChanged(): void {
    for (const listener of this.expiryListeners) listener()
    this.changed()
  }
}

export default EnterpriseAccount
