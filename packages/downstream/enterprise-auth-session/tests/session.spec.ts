import { describe, expect, it } from 'vitest'
import {
  enterpriseAccountScopeFromRecord,
  matchingEnterpriseSession,
} from '../src/index.ts'

const issuer = 'https://auth.example.com'
const clientId = 'web-test-client'
const grant = {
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

describe('enterprise account scope', () => {
  it('derives the shared account scope from a matching stored grant', () => {
    expect(enterpriseAccountScopeFromRecord(grant, `${issuer}/`, clientId))
      .toBe('65178287e7cbe79ec1a302494fcadf305c4ed30d23d5e825b4f15d324487cd28')
  })

  it('returns null for a missing record or a mismatched issuer or client ID', () => {
    expect(enterpriseAccountScopeFromRecord(undefined, issuer, clientId)).toBeNull()
    expect(enterpriseAccountScopeFromRecord(grant, 'https://other.example.com', clientId)).toBeNull()
    expect(enterpriseAccountScopeFromRecord(grant, issuer, 'other-client')).toBeNull()
  })

  it('rejects non-grant records and invalid stored sessions', () => {
    expect(() => enterpriseAccountScopeFromRecord({ kind: 'api-key' }, issuer, clientId))
      .toThrow('enterprise-account: invalid credential record')
    expect(() => enterpriseAccountScopeFromRecord({ kind: 'grant', payload: {} }, issuer, clientId))
      .toThrow('enterprise-account: invalid session payload')
  })

  it('returns the validated stored session only for the configured issuer and client ID', () => {
    expect(matchingEnterpriseSession(grant, issuer, clientId)).toMatchObject({
      issuer,
      clientId,
      userId: 'user-1',
    })
    expect(matchingEnterpriseSession(grant, 'https://other.example.com', clientId)).toBeNull()
  })

  it('preserves optional profile fields', () => {
    const session = matchingEnterpriseSession({
      ...grant,
      payload: {
        ...grant.payload,
        profile: {
          displayName: 'OIDC user',
          username: 'oidc-user',
          email: 'oidc@example.com',
          avatarUrl: 'https://auth.example.com/avatar.png',
        },
      },
    }, issuer, clientId)

    expect(session?.profile).toEqual({
      displayName: 'OIDC user',
      username: 'oidc-user',
      email: 'oidc@example.com',
      avatarUrl: 'https://auth.example.com/avatar.png',
    })
  })
})
