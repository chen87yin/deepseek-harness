// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import AuthorizationService from '@deepseek-ai/dsh-authorization'
import { credentialKey } from '@deepseek-ai/dsh-credentials'
import { LocalCredentialProvider } from '@deepseek-ai/dsh-credentials-local'
import { afterEach, expect, it, vi } from 'vitest'
import EnterpriseAccount from '../src/index.ts'

const cleanups: Array<() => Promise<unknown>> = []
const KEY = credentialKey('enterprise-account', 'session')
const issuer = 'https://auth.example.com'
const clientId = 'web-test-client'
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!()
  vi.unstubAllGlobals()
})

async function accountFixture(options: {
  recordIssuer?: string
  recordClientId?: string
  accessTokenExpiresAt?: number
} = {}) {
  const home = await mkdtemp(join(tmpdir(), 'dsh-enterprise-scope-'))
  const ctx = new Context()
  cleanups.push(() => rm(home, { recursive: true, force: true }))
  cleanups.push(() => ctx.fiber.dispose())
  await ctx.plugin(LocalCredentialProvider, { path: join(home, 'credentials.yaml'), watch: false })
  await ctx.plugin(AuthorizationService)
  await ctx.plugin(EnterpriseAccount, { issuer, clientId })
  await ctx.credentials.modifyRecord(KEY, () => Promise.resolve({
    kind: 'grant',
    payload: {
      version: 1,
      tenantId: 'tenant-1',
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      accessTokenExpiresAt: Date.now() + 60_000,
      scope: ['openid'],
      profile: { displayName: 'OIDC user' },
      issuer: options.recordIssuer ?? issuer,
      clientId: options.recordClientId ?? clientId,
      userId: 'user-1',
      ...options.accessTokenExpiresAt === undefined ? {} : { accessTokenExpiresAt: options.accessTokenExpiresAt },
    },
  }))
  return ctx
}

it.each([
  ['issuer', { recordIssuer: 'https://other.example.com' }],
  ['client ID', { recordClientId: 'other-client' }],
] as const)('treats a record with a mismatched %s as signed out before refresh or model access', async (_field, mismatch) => {
  const ctx = await accountFixture({ accessTokenExpiresAt: Date.now() - 1, ...mismatch })
  const fetchMock = vi.fn(async () => new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', fetchMock)

  await expect(ctx.enterpriseAccount.getState()).resolves.toMatchObject({ status: 'signed-out' })
  await expect(ctx.enterpriseAccount.getProfile()).resolves.toBeNull()
  await expect(ctx.enterpriseAccount.getAccountScope()).resolves.toBeNull()
  await expect(ctx.enterpriseAccount.resolveAccessTokenForOrigin(issuer)).resolves.toBeUndefined()
  await expect(ctx.enterpriseAccount.renewAccessTokenForOrigin(issuer)).resolves.toBeUndefined()
  expect(fetchMock).not.toHaveBeenCalled()

  await expect(ctx.enterpriseAccount.signOut()).resolves.toMatchObject({ status: 'signed-out' })
  await expect(ctx.credentials.readRecord(KEY)).resolves.toBeUndefined()
  expect(fetchMock).not.toHaveBeenCalled()
})
