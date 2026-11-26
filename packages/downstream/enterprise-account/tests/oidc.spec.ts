import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  authorizationUrl, createPkceTransaction, EnterpriseOidcError, refreshAccessToken,
} from '../src/oidc.ts'

afterEach(() => { vi.unstubAllGlobals() })

describe('enterprise OIDC authorization request', () => {
  it('uses S256 PKCE and account selection', () => {
    const pkce = createPkceTransaction()
    expect(pkce.challenge).toBe(createHash('sha256').update(pkce.verifier).digest('base64url'))
    const url = new URL(authorizationUrl({
      issuer: 'https://auth.example.com',
      authorization_endpoint: 'https://auth.example.com/oauth/authorize',
      token_endpoint: 'https://auth.example.com/oauth/token',
      userinfo_endpoint: 'https://auth.example.com/oauth/userinfo',
      jwks_uri: 'https://auth.example.com/oauth/jwks',
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      id_token_signing_alg_values_supported: ['RS256'],
    }, {
      clientId: 'dsh-desktop',
      redirectUri: 'http://127.0.0.1:43121/oauth/callback',
      scopes: ['openid', 'profile', 'email', 'offline_access'],
      state: pkce.state,
      nonce: pkce.nonce,
      challenge: pkce.challenge,
    }))
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('prompt')).toBe('select_account')
    expect(url.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:43121/oauth/callback')
  })

  it('distinguishes a rejected refresh grant from a transport failure', async () => {
    const metadata = {
      issuer: 'https://auth.example.com',
      authorization_endpoint: 'https://auth.example.com/oauth/authorize',
      token_endpoint: 'https://auth.example.com/oauth/token',
      userinfo_endpoint: 'https://auth.example.com/oauth/userinfo',
      jwks_uri: 'https://auth.example.com/oauth/jwks',
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      id_token_signing_alg_values_supported: ['RS256'],
    }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'invalid_grant' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    })))
    await expect(refreshAccessToken(metadata, {
      clientId: 'dsh-desktop', refreshToken: 'refresh-token', timeoutMs: 1000,
    })).rejects.toMatchObject({ code: 'invalid-grant' } satisfies Partial<EnterpriseOidcError>)

    vi.stubGlobal('fetch', vi.fn(async () => new Response('unavailable', { status: 503 })))
    await expect(refreshAccessToken(metadata, {
      clientId: 'dsh-desktop', refreshToken: 'refresh-token', timeoutMs: 1000,
    })).rejects.toMatchObject({ code: 'network' } satisfies Partial<EnterpriseOidcError>)
  })
})
