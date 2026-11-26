# Agent Note: Enterprise OIDC desktop authentication protocol

Status: proposed

English | [中文](2026-11-17-enterprise-oidc-desktop-authentication.zh.md)

## Problem

DSH Desktop needs a mandatory enterprise login before a user can enter the workspace. The current DeepSeek account provider obtains an optional DeepSeek Platform grant, while an API key or the welcome page's later-setup action can also admit the user. Its account token also supplies the DeepSeek account model route. The enterprise deployment instead uses one unified OIDC IdP for every customer, separates application login from model access, and partitions both backend and local data by tenant and account.

## Proposal

Add one Enterprise OIDC Provider and make its authenticated session the sole desktop-entry credential. The provider uses Authorization Code with PKCE through the system browser and a temporary loopback callback. A validated ID Token supplies `sub`, which is the globally unique, non-reused business user ID. A separate `tenant_id` claim identifies the data partition. One tenant can contain many accounts, and one account belongs to one tenant.

The provider keeps access and refresh tokens Host-only, exposes a credential-free account state to the renderer, refreshes sessions without changing identity or tenant, and returns to the enterprise login when refresh fails. It does not provide model credentials. Model API keys or model-gateway credentials remain separate configuration.

The client supports one issuer and one OIDC provider. It does not add a generic multi-Provider registry, tenant picker, or in-application account switch. A user who wants another account signs out and completes a new login.

The server-side endpoints, claims, token, refresh, revocation, tenant authorization, persistence, and Java acceptance contract are owned by the [Java backend protocol](2026-11-18-enterprise-oidc-java-backend-protocol.md).

## Desktop authorization flow

The Host binds a temporary listener to `127.0.0.1` on a random port and starts one local sign-in attempt. It creates `state`, `nonce`, and a PKCE verifier, sends the user through the system browser, and accepts only `GET /oauth/callback` on the exact listener authority.

The callback validates the single `state` value and authorization code before exchange. The Host then validates the ID Token and UserInfo subject and tenant through the server contract, stores the returned access and refresh tokens in the credential store, and publishes only the safe account state to the renderer.

The listener exists only for the active attempt and is removed after success, failure, cancellation, expiry, or provider disposal. Closing the welcome window or canceling the sign-in aborts the outstanding exchange and discards late results.

Refresh happens at most once concurrently for an account. A refresh that changes `sub` or `tenant_id` fails closed instead of replacing the active account. Definitive refresh rejection clears the local session and returns the application to enterprise login.

## Host service interface

The Host exposes one `enterpriseAccount` Remote service. Authentication and profile retrieval remain separate logical interfaces, but they share one package, lifetime, and Remote namespace. The renderer never receives tokens or raw ID Token or UserInfo responses.

```ts ignore-check
type EnterpriseUserId = Branded<'EnterpriseUserId'>
type TenantId = Branded<'TenantId'>
type EnterpriseAttemptId = Branded<'EnterpriseAttemptId'>
type PublicAuthErrorCode = 'network' | 'protocol' | 'expired' | 'storage'

interface EnterpriseIdentity {
  readonly issuer: string
  readonly userId: EnterpriseUserId
  readonly tenantId: TenantId
}

interface EnterpriseProfile {
  readonly identity: EnterpriseIdentity
  readonly displayName: string
  readonly username?: string
  readonly email?: string
  readonly avatarUrl?: string
}

interface EnterpriseAttemptView {
  readonly id: EnterpriseAttemptId
  readonly phase:
    | 'initializing'
    | 'waiting-browser'
    | 'exchanging'
    | 'committing'
    | 'succeeded'
    | 'cancelled'
    | 'expired'
    | 'failed'
  readonly authorizeUrl?: string
  readonly expiresAt?: number
  readonly errorCode?: PublicAuthErrorCode
}

type EnterpriseAuthState =
  | { readonly status: 'signed-out'; readonly attempt: EnterpriseAttemptView | null }
  | { readonly status: 'authenticated'; readonly identity: EnterpriseIdentity; readonly expiresAt: number; readonly attempt: null }

type EnterpriseProfileResult =
  | { readonly status: 'ready'; readonly profile: EnterpriseProfile }
  | { readonly status: 'unavailable'; readonly errorCode: PublicAuthErrorCode; readonly cached?: EnterpriseProfile }
  | { readonly status: 'signed-out' }

interface EnterpriseAccountRemote {
  getState(): Promise<EnterpriseAuthState>
  startSignIn(): Promise<EnterpriseAuthState>
  cancelSignIn(id: EnterpriseAttemptId): Promise<EnterpriseAuthState>
  signOut(): Promise<EnterpriseAuthState>
  watchState(signal: AbortSignal): AsyncIterable<EnterpriseAuthState>
  getProfile(): Promise<EnterpriseProfileResult>
  refreshProfile(): Promise<EnterpriseProfileResult>
}
```

`getState()` reads durable session presence. `startSignIn()` creates one attempt and returns after the authorization URL is available. The desktop shell opens that URL in the system browser. `watchState()` publishes attempt progress and credential changes. `getProfile()` reads the current cached profile, while `refreshProfile()` calls UserInfo and handles one refresh after an access-token rejection.

## Mandatory application admission

Desktop enters the workspace only when `getState()` reports `authenticated`. The startup check, workspace transition, custom-protocol deep link, window recreation, sign-out, session expiry, and renderer recovery apply the same admission rule.

API-key presence never admits the workspace. The enterprise welcome flow removes the API-key and later-setup paths for application entry. Model credential configuration stays available only after successful enterprise authentication.

## Tenant and local data isolation

The business API derives both user and tenant authority from the validated access token. The desktop uses `issuer + sub` as the stable account scope and verifies the stored `tenant_id` for that account.

Session, workspace, settings, file cache, and other local account data must be stored under that account scope. Signing in as another account must not expose the previous account's local data. The implementation must establish the account scope before it starts the Host that opens workspace data.

## Failure handling

The public account state uses four safe failure categories: `network`, `protocol`, `expired`, and `storage`. Cancellation is a terminal attempt outcome rather than an error. Internal diagnostics may identify the failed OIDC stage but must not include authorization codes, PKCE verifiers, tokens, cookies, raw claims, or response bodies.

Invalid `state` or `nonce`, issuer, audience, signature, subject, or tenant is a protocol failure and cannot produce authentication. A failed local credential write leaves the session signed out. A failed refresh that is not definitive retains only an unexpired access token.

## Acceptance criteria

- A real Desktop Host completes the loopback Authorization Code flow with PKCE and stores the validated session without exposing tokens to the renderer.
- Invalid state, nonce, issuer, audience, signature, subject, or tenant fails closed without exchanging or accepting credentials.
- A refresh preserves `issuer`, `sub`, and `tenant_id`; concurrent callers share one refresh and refresh-token rotation is atomic.
- Local sign-out revokes the captured refresh token best-effort and returns to enterprise login even when revocation fails.
- No API-key or later-setup path enters the workspace while enterprise authentication is mandatory.
- Account A's local workspace data is unreachable after signing out and signing in as account B.
- The enterprise access token is absent from every model request and model credential lookup.

## Alternatives considered

- **Keep the DeepSeek-compatible account protocol behind a gateway.** This would reuse existing UI and service code, but the unified authentication service would inherit DeepSeek-specific endpoints, balance, notification, and account-model semantics unrelated to enterprise login.
- **Add a generic multi-Provider framework.** This would support several IdPs or protocols, but every customer uses the same issuer and the product has no Provider selection or tenant-selection requirement.
- **Use tenant ID as the user identity.** One tenant contains multiple accounts, so tenant identity cannot distinguish users or authorize account-specific data.
- **Keep API-key or later setup as an application-entry fallback.** Either path bypasses the mandatory enterprise login.
- **Use the enterprise access token for model requests.** This couples application authentication to model credentials even though the deployment keeps the model gateway independent.
- **Allow in-application account switching.** The product requires sign-out followed by a new login; maintaining several active account homes and sessions adds lifecycle and local-data isolation complexity without a required user flow.

## Risks

The IdP's browser session can automatically select the previous account after local sign-out. The required `prompt=select_account` flow and account-selection page mitigate that failure; backend qualification must prove that another account can be selected.

Refresh-token revocation is best effort after local deletion, so an unavailable revocation endpoint can leave a refresh token valid remotely until its own expiry or administrative revocation.

Account-scoped local data requires the Desktop startup lifecycle to know the account before it opens workspace storage. Reusing one local data root would expose previous-account Sessions and workspace files.

The mandatory login is a product-entry control in Desktop. It does not by itself authorize every local Host API call; a deployment that treats local processes as untrusted must add a separate Host admission requirement.
