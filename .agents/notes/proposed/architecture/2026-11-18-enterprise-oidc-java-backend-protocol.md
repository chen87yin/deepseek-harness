# Agent Note: Enterprise OIDC protocol for the Java backend

Status: proposed

English | [中文](2026-11-18-enterprise-oidc-java-backend-protocol.zh.md)

## Problem

The Java backend team needs a standalone contract for the unified authentication service and the APIs that consume its tokens. The DSH desktop implementation includes local process lifecycle, renderer state, and account-scoped desktop storage that do not belong in the server implementation.

## Proposal

Implement one OIDC identity provider and resource-server authorization contract for all customers. The service signs in users from many tenants, issues access and refresh tokens, serves UserInfo, revokes refresh tokens, and supplies tenant-scoped authorization data to business APIs. It does not issue or validate model-gateway credentials.

The OIDC `sub` claim is the globally unique, never-reused business user ID. The `tenant_id` claim is a separate required value. A tenant can contain many accounts, and an account belongs to one tenant.

## Service responsibilities

| Component | Responsibility |
|---|---|
| OIDC discovery | Publishes issuer, endpoint, capability, and signing metadata |
| Authorization service | Authenticates users, supports account selection, validates PKCE, and issues one-time codes |
| Token service | Exchanges codes, rotates refresh tokens, and signs access and ID tokens |
| UserInfo service | Returns the current safe account profile for a valid access token |
| Revocation service | Revokes a refresh-token session and its rotated token family |
| Business API security | Validates access tokens and derives the authorized tenant and user |

## Client registration

| Setting | Value |
|---|---|
| Client ID | `dsh-desktop` |
| Client type | Public native client |
| Client secret | None |
| Allowed redirect host | Exactly `127.0.0.1` |
| Allowed redirect path | Exactly `/oauth/callback` |
| Allowed redirect port | Any dynamic port |
| Authorization grant | `authorization_code` |
| Refresh grant | `refresh_token` |
| PKCE | Required, `S256` only |
| Scopes | `openid`, `profile`, `email`, `offline_access` |
| Account selection | `prompt=select_account` |
| ID Token signing | `RS256` |
| Access Token signing | `RS256` |

The authorization server must reject a redirect URI with another scheme, host, path, query, or fragment. Dynamic ports are valid only on `127.0.0.1`.

## Discovery metadata

The issuer must publish HTTPS discovery metadata at `/.well-known/openid-configuration`.

```json
{
  "issuer": "https://auth.example.com",
  "authorization_endpoint": "https://auth.example.com/oauth/authorize",
  "token_endpoint": "https://auth.example.com/oauth/token",
  "userinfo_endpoint": "https://auth.example.com/oauth/userinfo",
  "jwks_uri": "https://auth.example.com/oauth/jwks",
  "revocation_endpoint": "https://auth.example.com/oauth/revoke",
  "response_types_supported": ["code"],
  "grant_types_supported": ["authorization_code", "refresh_token"],
  "code_challenge_methods_supported": ["S256"],
  "token_endpoint_auth_methods_supported": ["none"],
  "scopes_supported": ["openid", "profile", "email", "offline_access"],
  "id_token_signing_alg_values_supported": ["RS256"]
}
```

The discovery document and JWKS may be cached. A signing-key rotation publishes a new `kid` while retaining the old public key until every token signed by it has expired.

## Authorization endpoint

The authorization endpoint requires `response_type=code`, the registered `client_id`, an exact allowed redirect URI, a requested scope within the registered scopes, `S256` PKCE, `state`, and `nonce`.

```text
GET /oauth/authorize
  ?response_type=code
  &client_id=dsh-desktop
  &redirect_uri=http://127.0.0.1:43121/oauth/callback
  &scope=openid%20profile%20email%20offline_access
  &state=client-state
  &nonce=client-nonce
  &code_challenge=client-challenge
  &code_challenge_method=S256
  &prompt=select_account
```

The service authenticates the tenant account and lets the user select the account to use. It issues one authorization code that is bound to the client, account, tenant, redirect URI, PKCE challenge, and nonce. The code is single-use and expires after 60 seconds.

The redirect returns the original `state` and the authorization code. The service must not redirect to a URI that failed validation.

## Token endpoint

The token endpoint accepts `application/x-www-form-urlencoded` requests from the public client without a client secret. It rejects a code exchange when the verifier, redirect URI, client, code status, account status, or tenant status is invalid.

```text
POST /oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code
code=authorization-code
redirect_uri=http://127.0.0.1:43121/oauth/callback
client_id=dsh-desktop
code_verifier=pkce-verifier
```

The successful response has this form.

```json
{
  "access_token": "signed-access-token",
  "token_type": "Bearer",
  "expires_in": 900,
  "refresh_token": "opaque-refresh-token",
  "id_token": "signed-id-token",
  "scope": "openid profile email offline_access"
}
```

Token responses use `Cache-Control: no-store` and `Pragma: no-cache`. The authorization code is consumed exactly once, including when a later step such as refresh-token persistence fails.

## Token claims

The access token is a signed JWT for the business API. It contains `iss`, `sub`, `tenant_id`, `aud`, `iat`, and `exp`. The `aud` value is the configured business API audience, not the desktop client ID.

The ID Token is a signed JWT for `dsh-desktop`. It contains `iss`, `sub`, `tenant_id`, `aud`, `iat`, `exp`, and `nonce`. The `aud` value must exactly contain `dsh-desktop`.

`sub` is the canonical business user ID. The service must never reuse a deleted `sub`, and it must not emit a separate authoritative `user_id` claim. The service preserves the same `sub` and `tenant_id` across login and refresh while the account remains active.

Access tokens expire after 15 minutes by default. Refresh tokens are opaque, contain at least 256 bits of entropy, and are stored only as a hash. ID Tokens and access tokens use `RS256` and include a resolvable `kid`.

## UserInfo

UserInfo requires `Authorization: Bearer <access-token>` and returns the current account profile.

```json
{
  "sub": "user-10001",
  "tenant_id": "tenant-a",
  "name": "Alice",
  "preferred_username": "alice",
  "email": "alice@tenant-a.example",
  "email_verified": true,
  "picture": "https://auth.example.com/avatars/user-10001"
}
```

`sub` and `tenant_id` are required. Optional display fields are omitted when unavailable. An invalid token, disabled account, disabled tenant, or deleted account returns HTTP 401 with `WWW-Authenticate: Bearer`.

## Refresh

Refresh uses the same token endpoint.

```text
POST /oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=refresh_token
refresh_token=opaque-refresh-token
client_id=dsh-desktop
```

Every successful refresh consumes the presented refresh token and returns a new opaque refresh token in the same token family. Reuse of an already consumed refresh token revokes the complete token family and returns `invalid_grant`.

A refresh response contains a new access token and refresh token. It may omit `id_token`; the client keeps the stored public identity. If `id_token` is present, it contains the same `sub`, `tenant_id`, issuer, and client audience as the login response.

Refresh fails with `invalid_grant` for an expired, revoked, unknown, or consumed token, an inactive account, or an inactive tenant. Refresh tokens expire after 30 days unless the deployment configures a shorter lifetime.

## Revocation

The revocation endpoint accepts public-client requests without a secret.

```text
POST /oauth/revoke
Content-Type: application/x-www-form-urlencoded

token=opaque-refresh-token
token_type_hint=refresh_token
client_id=dsh-desktop
```

A valid revocation request revokes the complete refresh-token family and returns HTTP 200. An unknown or already revoked token also returns HTTP 200, as required for token revocation. Revocation does not invalidate an already issued access token; access-token lifetime bounds that residual access.

## Business API authorization

Every first-party business API validates the access token signature, `iss`, `aud`, `exp`, `sub`, and `tenant_id`. The backend derives the authorized user and tenant from these claims.

The API must not trust `user_id`, `account_id`, or `tenant_id` supplied by a query parameter, request header, or request body. If a route contains a tenant identifier, the service must require it to match the validated `tenant_id` claim.

The API uses tenant and account status checks when immediate disablement is required. A token issued before disablement remains structurally valid until `exp`, so sensitive endpoints must also consult current account and tenant status or rely on a configured maximum access-token lifetime.

## Persistence constraints

| Entity | Required constraints |
|---|---|
| Tenant | Stable ID and status |
| Account | Globally unique, never-reused `sub`, one `tenant_id`, status, and credentials |
| Authorization code | Unique hash, one-time state, expiry, client, redirect URI, PKCE challenge, nonce, account, and tenant |
| Refresh token | Unique hash, token-family ID, account, tenant, client, expiry, consumption state, and revocation state |
| Signing key | `kid`, algorithm, private-key reference, activation state, and retirement state |

Authorization codes and refresh tokens are high-entropy random values. Persist a cryptographic hash instead of the raw value. PKCE verifiers are never persisted; store only the challenge. Rotate refresh tokens inside one transaction that also records consumption of the predecessor.

## Error responses

OAuth endpoints return JSON errors with `error` and an optional non-secret `error_description`.

```json
{
  "error": "invalid_grant",
  "error_description": "The authorization grant is invalid."
}
```

Malformed inputs use `invalid_request`, authentication failures use `invalid_client`, invalid codes or refresh tokens use `invalid_grant`, unsupported grants use `unsupported_grant_type`, and invalid scopes use `invalid_scope`.

Errors never include authorization codes, PKCE verifiers, access tokens, refresh tokens, passwords, raw claims, signing keys, or stack traces. Logs identify the operation and failure category without recording those values.

## Acceptance criteria

- Discovery returns the configured issuer and every required endpoint, grant, scope, PKCE, and signing capability.
- The authorization endpoint accepts dynamic loopback ports only on `127.0.0.1` with path `/oauth/callback` and rejects every other redirect.
- A code is single-use, expires after 60 seconds, and is bound to the client, redirect, PKCE challenge, nonce, account, and tenant.
- Access and ID Tokens carry correct issuer, audience, `sub`, `tenant_id`, `iat`, `exp`, and `kid` values.
- UserInfo returns HTTP 401 after the access token expires, the account is disabled, or the tenant is disabled.
- Refresh rotates the token, preserves identity and tenant, and revokes the complete family when a consumed token is reused.
- Revocation returns HTTP 200 for valid, unknown, and already revoked refresh tokens while revoking an existing family.
- Business APIs reject a tenant supplied by the client when it differs from the access-token claim.
- Tests prove that logs and error responses contain no credential or raw-token material.

## Alternatives considered

- **Use an opaque access token with introspection for every API request.** This centralizes validity checks but adds an authentication-service round trip to every business request. Signed short-lived JWT access tokens make tenant authorization local.
- **Use the same token for login and model access.** The deployment keeps the model gateway independent, so model credentials do not belong in the enterprise identity service.
- **Use tenant ID as the user ID.** A tenant has multiple accounts, so tenant identity cannot distinguish users.
- **Support multiple IdPs in the first version.** Every customer uses the same issuer; a multi-IdP registry adds configuration and selection behavior without a current product requirement.
- **Reuse refresh tokens until expiry.** Reuse without rotation prevents detection of copied refresh tokens and expands the impact of leakage.

## Risks

The IdP browser session can select the previous account after the desktop user signs out. The authorization service must honor `prompt=select_account` and prove that another account can be selected.

Short access-token lifetime limits delay after account or tenant disablement. Business APIs that need immediate revocation must check current account state or use a server-side revocation mechanism.

Signing-key retirement must not remove a key before every access and ID Token signed with it expires. Incorrect key retirement breaks all consumers that still cache tokens.

Tenant authorization fails closed when `tenant_id` is absent, malformed, unknown, inactive, or inconsistent with the account. Treating a missing tenant as a default tenant would cross the required data boundary.
