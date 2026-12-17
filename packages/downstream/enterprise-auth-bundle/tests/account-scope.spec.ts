import { beforeEach, expect, it, vi } from 'vitest'

const native = vi.hoisted(() => ({
  password: null as string | null,
  calls: [] as Array<{ service: string; account: string }>,
}))

vi.mock('@napi-rs/keyring', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@napi-rs/keyring')>()
  class Entry {
    constructor(service: string, account: string) {
      native.calls.push({ service, account })
    }

    getPassword(): string | null {
      return native.password
    }
  }
  return { ...actual, Entry }
})

import { resolveStoredEnterpriseAccountScope } from '../src/index.ts'

const issuer = 'https://auth.example.com'
const clientId = 'web-test-client'
const record = {
  kind: 'grant',
  payload: {
    version: 1,
    issuer,
    clientId,
    userId: 'user-1',
    tenantId: 'tenant-1',
    accessToken: 'access-token',
    refreshToken: 'refresh-token',
    accessTokenExpiresAt: Date.now() + 60_000,
    scope: ['openid'],
    profile: { displayName: 'OIDC user' },
  },
} as const

beforeEach(() => {
  native.password = null
  native.calls.length = 0
})

it('reads the enterprise session once and derives its scope with the configured issuer and client ID', () => {
  native.password = JSON.stringify(record)

  expect(resolveStoredEnterpriseAccountScope(issuer, clientId))
    .toBe('65178287e7cbe79ec1a302494fcadf305c4ed30d23d5e825b4f15d324487cd28')
  expect(native.calls).toEqual([{
    service: 'com.shine-ai.harness.credentials',
    account: 'record:enterprise-account/session',
  }])
})

it('returns null when no enterprise session is stored', () => {
  expect(resolveStoredEnterpriseAccountScope(issuer, clientId)).toBeNull()
  expect(native.calls).toHaveLength(1)
})

it('rejects invalid serialized JSON', () => {
  native.password = '{'

  expect(() => resolveStoredEnterpriseAccountScope(issuer, clientId))
    .toThrow('enterprise-auth-bundle: stored enterprise session is not JSON')
})
