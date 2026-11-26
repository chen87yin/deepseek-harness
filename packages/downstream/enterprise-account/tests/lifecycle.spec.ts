// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import AuthorizationService from '@deepseek-ai/dsh-authorization'
import { credentialKey } from '@deepseek-ai/dsh-credentials'
import { LocalCredentialProvider } from '@deepseek-ai/dsh-credentials-local'
import { afterEach, expect, it, vi } from 'vitest'
import type { EnterpriseProfile, EnterpriseUserId, TenantId } from '../src/types.ts'
import EnterpriseAccount from '../src/index.ts'

const cleanups: Array<() => Promise<unknown>> = []
const KEY = credentialKey('enterprise-account', 'session')
const profile: Omit<EnterpriseProfile, 'identity'> = { displayName: 'OIDC user' }

afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function metadata(issuer: string): object {
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    userinfo_endpoint: `${issuer}/oauth/userinfo`,
    jwks_uri: `${issuer}/oauth/jwks`,
    revocation_endpoint: `${issuer}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    id_token_signing_alg_values_supported: ['RS256'],
  }
}

async function accountFixture(issuer: string, accessTokenExpiresAt = Date.now() + 60_000) {
  const home = await mkdtemp(join(tmpdir(), 'dsh-enterprise-account-'))
  const ctx = new Context()
  cleanups.push(() => rm(home, { recursive: true, force: true }))
  cleanups.push(() => ctx.fiber.dispose())
  await ctx.plugin(LocalCredentialProvider, { path: join(home, 'credentials.yaml'), watch: false })
  await ctx.plugin(AuthorizationService)
  await ctx.plugin(EnterpriseAccount, { issuer })
  await ctx.credentials.modifyRecord(KEY, () => Promise.resolve({
    kind: 'grant',
    payload: {
      version: 1,
      issuer,
      clientId: 'dsh-desktop',
      userId: 'user-1' as EnterpriseUserId,
      tenantId: 'tenant-1' as TenantId,
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      accessTokenExpiresAt,
      scope: ['openid'],
      profile,
    },
  }))
  return ctx
}

it('keeps sign-out changes separate from definitive session expiry', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-enterprise-account-'))
  cleanups.push(() => rm(home, { recursive: true, force: true }))
  const ctx = new Context()
  cleanups.push(() => ctx.fiber.dispose())
  await ctx.plugin(LocalCredentialProvider, { path: join(home, 'credentials.yaml'), watch: false })
  await ctx.plugin(AuthorizationService)
  await ctx.plugin(EnterpriseAccount, { issuer: 'http://127.0.0.1:1' })
  await ctx.credentials.modifyRecord(KEY, () => Promise.resolve({
    kind: 'grant',
    payload: {
      version: 1,
      issuer: 'http://127.0.0.1:1',
      clientId: 'dsh-desktop',
      userId: 'user-1' as EnterpriseUserId,
      tenantId: 'tenant-1' as TenantId,
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      accessTokenExpiresAt: Date.now() + 60_000,
      scope: ['openid'],
      profile,
    },
  }))

  const lifetime = new AbortController()
  const accountChanges = ctx.enterpriseAccount.watch(lifetime.signal)[Symbol.asyncIterator]()
  const expiryChanges = ctx.enterpriseAccount.watchExpiry(lifetime.signal)[Symbol.asyncIterator]()
  expect(await accountChanges.next()).toMatchObject({
    done: false,
    value: { type: 'snapshot', state: { status: 'credential-stored' } },
  })
  expect(await ctx.enterpriseAccount.resolveAccessTokenForOrigin('http://127.0.0.1:1')).toMatchObject({
    accessToken: 'access-token',
    userId: 'user-1',
    tenantId: 'tenant-1',
  })
  expect(await ctx.enterpriseAccount.resolveAccessTokenForOrigin('http://127.0.0.1:2')).toBeUndefined()
  const expiry = expiryChanges.next()
  const changed = accountChanges.next()

  expect(await ctx.enterpriseAccount.signOut({ version: 'test', locale: 'en', timezoneOffsetSeconds: 0 }))
    .toMatchObject({ status: 'signed-out', attempt: null })
  expect(await changed).toMatchObject({
    done: false,
    value: { type: 'snapshot', state: { status: 'signed-out' } },
  })
  expect(await Promise.race([
    expiry,
    new Promise(resolve => setTimeout(() => { resolve('pending') }, 25)),
  ])).toBe('pending')

  lifetime.abort()
  expect(await expiry).toEqual({ done: true, value: undefined })
  expect(await accountChanges.next()).toEqual({ done: true, value: undefined })
})

it('forces token renewal for the exact issuer origin', async () => {
  const issuer = 'https://auth.example.com'
  const ctx = await accountFixture(issuer)
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url === `${issuer}/.well-known/openid-configuration`) return Response.json(metadata(issuer))
    if (url === `${issuer}/oauth/token`) {
      expect(init?.body).toBeInstanceOf(URLSearchParams)
      if (!(init?.body instanceof URLSearchParams)) throw new Error('token request body is not form data')
      expect(init.body.get('grant_type')).toBe('refresh_token')
      expect(init.body.get('refresh_token')).toBe('refresh-token')
      return Response.json({
        access_token: 'renewed-access-token',
        token_type: 'Bearer',
        expires_in: 3_600,
        refresh_token: 'rotated-refresh-token',
        scope: 'openid model_gateway',
      })
    }
    return new Response('missing', { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)

  await expect(ctx.enterpriseAccount.renewAccessTokenForOrigin('not a URL')).resolves.toBeUndefined()
  await expect(ctx.enterpriseAccount.renewAccessTokenForOrigin('https://other.example.com')).resolves.toBeUndefined()
  expect(fetchMock).not.toHaveBeenCalled()

  await expect(ctx.enterpriseAccount.renewAccessTokenForOrigin(issuer)).resolves.toMatchObject({
    accessToken: 'renewed-access-token',
    userId: 'user-1',
    tenantId: 'tenant-1',
  })
  const record = await ctx.credentials.readRecord(KEY)
  expect(record).toMatchObject({
    kind: 'grant',
    payload: {
      accessToken: 'renewed-access-token',
      refreshToken: 'rotated-refresh-token',
      scope: ['openid', 'model_gateway'],
    },
  })
})

it('keeps an issuer path for discovery while trusting the same API origin', async () => {
  const issuer = 'https://auth.example.com/api'
  const ctx = await accountFixture(issuer)
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url === `${issuer}/.well-known/openid-configuration`) return Response.json(metadata(issuer))
    if (url === `${issuer}/oauth/token`) {
      return Response.json({
        access_token: 'path-renewed-access-token',
        token_type: 'Bearer',
        expires_in: 3_600,
        refresh_token: 'path-renewed-refresh-token',
      })
    }
    return new Response('missing', { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)

  await expect(ctx.enterpriseAccount.resolveAccessTokenForOrigin('https://auth.example.com')).resolves.toMatchObject({
    accessToken: 'access-token',
  })
  await expect(ctx.enterpriseAccount.renewAccessTokenForOrigin('https://auth.example.com')).resolves.toMatchObject({
    accessToken: 'path-renewed-access-token',
  })
  expect(fetchMock.mock.calls[0]?.[0]).toBe(`${issuer}/.well-known/openid-configuration`)
})

it('reports a transient forced-renewal failure without deleting the session', async () => {
  const issuer = 'https://auth.example.com'
  const ctx = await accountFixture(issuer, Date.now() - 1)
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })))

  await expect(ctx.enterpriseAccount.resolveAccessTokenForOrigin(issuer)).rejects.toMatchObject({
    code: 'network',
  })
  await expect(ctx.enterpriseAccount.getState()).resolves.toMatchObject({
    status: 'credential-stored',
  })
  await expect(ctx.enterpriseAccount.renewAccessTokenForOrigin(issuer)).rejects.toMatchObject({
    code: 'network',
  })
  await expect(ctx.credentials.readRecord(KEY)).resolves.toMatchObject({
    kind: 'grant',
    payload: { refreshToken: 'refresh-token' },
  })
})

it('retries one transient refresh after 60 seconds and recovers', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-20T08:00:00Z'))
  const issuer = 'https://auth.example.com'
  const ctx = await accountFixture(issuer, Date.now() - 1)
  let tokenCalls = 0
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url === `${issuer}/.well-known/openid-configuration`) return Response.json(metadata(issuer))
    if (url === `${issuer}/oauth/token`) {
      tokenCalls++
      return tokenCalls === 1
        ? new Response(null, { status: 503 })
        : Response.json({
          access_token: 'retried-access-token',
          token_type: 'Bearer',
          expires_in: 3_600,
          refresh_token: 'retried-refresh-token',
        })
    }
    return new Response('missing', { status: 404 })
  }))

  await expect(ctx.enterpriseAccount.resolveAccessTokenForOrigin(issuer)).rejects.toMatchObject({
    code: 'network',
  })
  await expect(ctx.enterpriseAccount.resolveAccessTokenForOrigin(issuer)).rejects.toMatchObject({
    code: 'network',
  })
  expect(tokenCalls).toBe(1)
  const updated = Promise.withResolvers<undefined>()
  ctx.on('credentials/record-updated', () => { updated.resolve(undefined) })
  await vi.advanceTimersByTimeAsync(60_000)
  await updated.promise

  expect(tokenCalls).toBe(2)
  await expect(ctx.credentials.readRecord(KEY)).resolves.toMatchObject({
    kind: 'grant',
    payload: {
      accessToken: 'retried-access-token',
      refreshToken: 'retried-refresh-token',
    },
  })
})

it('signs out after two consecutive transient refresh failures', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-20T08:00:00Z'))
  const issuer = 'https://auth.example.com'
  const ctx = await accountFixture(issuer, Date.now() - 1)
  const expired = Promise.withResolvers<undefined>()
  ctx.on('enterprise-account/session-expired', () => { expired.resolve(undefined) })
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url === `${issuer}/.well-known/openid-configuration`) return Response.json(metadata(issuer))
    if (url === `${issuer}/oauth/token`) return new Response(null, { status: 503 })
    return new Response('missing', { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)

  await expect(ctx.enterpriseAccount.resolveAccessTokenForOrigin(issuer)).rejects.toMatchObject({
    code: 'network',
  })
  await vi.advanceTimersByTimeAsync(60_000)
  await expired.promise

  expect(fetchMock.mock.calls.filter(([input]) =>
    (input instanceof Request ? input.url : input.toString()).endsWith('/oauth/token'))).toHaveLength(2)
  await expect(ctx.credentials.readRecord(KEY)).resolves.toBeUndefined()
})

it('ends the session when a forced renewal is definitively rejected', async () => {
  const issuer = 'https://auth.example.com'
  const ctx = await accountFixture(issuer)
  let expired = false
  ctx.on('enterprise-account/session-expired', () => { expired = true })
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url === `${issuer}/.well-known/openid-configuration`) return Response.json(metadata(issuer))
    if (url === `${issuer}/oauth/token`) return Response.json({ error: 'invalid_grant' }, { status: 400 })
    return new Response('missing', { status: 404 })
  }))

  await expect(ctx.enterpriseAccount.renewAccessTokenForOrigin(issuer)).resolves.toBeUndefined()
  await expect(ctx.credentials.readRecord(KEY)).resolves.toBeUndefined()
  expect(expired).toBe(true)
})
