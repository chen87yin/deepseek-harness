import { beforeEach, expect, it, vi } from 'vitest'
import { credentialKey } from '@deepseek-ai/dsh-credentials'

const readCredentialRecordSync = vi.hoisted(() => vi.fn())
vi.mock('@deepseek-ai/dsh-credentials-keyring', () => ({ readCredentialRecordSync }))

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
  readCredentialRecordSync.mockReset()
})

it('reads the enterprise session once and derives its scope with the configured issuer and client ID', () => {
  readCredentialRecordSync.mockReturnValue(record)

  expect(resolveStoredEnterpriseAccountScope(issuer, clientId))
    .toBe('65178287e7cbe79ec1a302494fcadf305c4ed30d23d5e825b4f15d324487cd28')
  expect(readCredentialRecordSync).toHaveBeenCalledTimes(1)
  expect(readCredentialRecordSync).toHaveBeenCalledWith(credentialKey('enterprise-account', 'session'))
})

it('returns null when no enterprise session is stored', () => {
  readCredentialRecordSync.mockReturnValue(undefined)

  expect(resolveStoredEnterpriseAccountScope(issuer, clientId)).toBeNull()
  expect(readCredentialRecordSync).toHaveBeenCalledTimes(1)
})
