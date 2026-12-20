# Enterprise desktop identity

English | [中文](enterprise-desktop.zh.md)

[`@deepseek-ai/dsh-enterprise-account`](../../packages/downstream/enterprise-account/README.md) owns enterprise OIDC login, same-origin access grants, safe account state, and definitive session expiry. [`@deepseek-ai/dsh-enterprise-model-gateway`](../../packages/downstream/enterprise-model-gateway/README.md) consumes the Host-only access grant to install an account-scoped model route. [`@deepseek-ai/dsh-merchant-report`](../../packages/downstream/merchant-report/README.md) consumes that grant for the enterprise-authenticated `ctx.merchantReport` service. The end-to-end protocol is in [Enterprise desktop authentication and model gateway](../enterprise-desktop-authentication.md).

The merchant report service publishes `MerchantReport`, `MerchantShop`, `MerchantReportJobStatus`, `MerchantReportJob`, `MerchantReportJobPage`, `MerchantReportArtifactType`, `MerchantReportArtifact`, `MerchantReportJobDetail`, `MerchantReportSubmit`, `MerchantReportJobAccepted`, `MerchantReportJobListRequest`, and `MerchantReportResult` from its [package contract](../../packages/downstream/merchant-report/README.md).

Source: [`packages/downstream/enterprise-account/src/types.ts`](../../packages/downstream/enterprise-account/src/types.ts)

## Public types

The public types separate branded identity, Host-only access grants, non-secret Client state, and the persisted session record. The OIDC `sub` claim supplies the global user ID; `tenantId` remains a separate data-partition ID.

```ts type-equiv
/** Globally unique, never-reused enterprise user ID from the OIDC subject. */
type EnterpriseUserId = Branded<'EnterpriseUserId'>
```

```ts type-equiv
/** Tenant partition that owns the authenticated account. */
type TenantId = Branded<'TenantId'>
```

```ts type-equiv
/** Public account identity shared by Host and Client. */
interface EnterpriseIdentity {
  readonly issuer: string
  readonly userId: EnterpriseUserId
  readonly tenantId: TenantId
}
```

```ts type-equiv
/** Host-only access grant for a same-origin enterprise API request. */
interface EnterpriseAccessGrant {
  readonly accessToken: string
  readonly accessTokenExpiresAt: number
  readonly userId: EnterpriseUserId
  readonly tenantId: TenantId
}
```

```ts type-equiv
/** Safe enterprise profile fields. */
interface EnterpriseProfile {
  readonly identity: EnterpriseIdentity
  readonly displayName: string
  readonly username?: string
  readonly email?: string
  readonly avatarUrl?: string
}
```

```ts type-equiv
/** One non-secret account-level notice exposed to the Client. */
interface EnterpriseAccountNotice {
  readonly kind: 'model-gateway-refresh-paused'
  readonly sequence: number
}
```

```ts type-equiv
/** Public failure classes rendered through Client localization. */
type EnterpriseAuthErrorCode = 'no-response' | 'network' | 'protocol' | 'expired' | 'storage'
```

```ts type-equiv
/** One sign-in attempt exposed without PKCE or token material. */
interface EnterpriseSignInAttempt {
  readonly id: SignInAttemptId
  readonly phase: 'initializing' | 'waiting-browser' | 'exchanging' | 'committing' | 'succeeded' | 'cancelled' | 'expired' | 'failed'
  readonly authorizeUrl?: string
  readonly expiresAt?: number
  readonly errorCode?: EnterpriseAuthErrorCode
}
```

```ts type-equiv
/** Wire-compatible account state for the native Desktop welcome flow. */
interface EnterpriseAccountView {
  readonly status: 'signed-out' | 'credential-stored'
  readonly links: { readonly usageUrl: string; readonly topUpUrl: string }
  readonly attempt: EnterpriseSignInAttempt | null
}
```

```ts type-equiv
/** Ordered account stream update. */
interface EnterpriseAccountUpdate {
  readonly type: 'snapshot' | 'credentials-changed'
  readonly state: EnterpriseAccountView
}
```

```ts type-equiv
/** Host-only persisted session. */
interface PersistedEnterpriseSessionV1 {
  readonly version: 1
  readonly issuer: string
  readonly clientId: string
  readonly userId: EnterpriseUserId
  readonly tenantId: TenantId
  readonly accessToken: string
  readonly refreshToken: string
  readonly accessTokenExpiresAt: number
  readonly scope: readonly string[]
  readonly profile: Omit<EnterpriseProfile, 'identity'>
}
```

## Runtime ownership

The Host owns discovery, PKCE secrets, authorization-code exchange, token rotation, UserInfo validation, and same-origin grant resolution. The Client receives only account profiles, attempt phases, and non-secret notices.

The account scope is a SHA-256 digest of issuer and user ID. It selects the account-local Session and storage roots. The [enterprise authentication session library](../../packages/downstream/enterprise-auth-session/README.md) validates stored grants and derives that scope; the [authentication bundle](../../packages/downstream/enterprise-auth-bundle/README.md) owns profile composition, while [credentials](credentials.md) owns the generic reference and record seams.

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxenterpriseaccount--enterpriseaccount"></a>

### `ctx.enterpriseAccount` — `EnterpriseAccount`

Enterprise account lifecycle and safe Remote state.

```ts cordis-catalog
/**
 * Read the current safe account state.
 * @returns current safe account state.
 */
@Remote async getState(): Promise<EnterpriseAccountView>

/**
 * Read the authenticated account's local storage scope.
 * @returns stable local storage scope for the authenticated issuer and user, or null when signed out.
 */
@Remote async getAccountScope(): Promise<string | null>

/**
 * Read the current enterprise profile.
 * @returns the authenticated enterprise profile, or null while signed out.
 */
@Remote async getProfile(): Promise<EnterpriseProfile | null>

/**
 * Read the current non-secret account notice.
 * @returns the current notice, or null while signed out or without one.
 */
@Remote async getNotice(): Promise<EnterpriseAccountNotice | null>

/**
 * Publish or clear one non-secret account notice.
 * @param notice - notice fields without sequence, or null to clear.
 */
setAccountNotice(notice: Omit<EnterpriseAccountNotice, 'sequence'> | null): void

/**
 * Resolve the Host-only access grant for a request to the exact issuer origin.
 * @param origin - intended HTTP API origin.
 * @returns the access grant, or undefined for another origin or a signed-out account.
 * @throws {@link EnterpriseOidcError} when an expiring grant cannot be renewed temporarily.
 */
async resolveAccessTokenForOrigin(origin: string): Promise<EnterpriseAccessGrant | undefined>

/**
 * Renew the current enterprise session for a request to the exact issuer origin.
 * Transient renewal failures reject; only no session or definitive rejection resolves to undefined.
 * @param origin - intended HTTP API origin.
 * @returns the renewed access grant for that origin.
 */
async renewAccessTokenForOrigin(origin: string): Promise<EnterpriseAccessGrant | undefined>

/**
 * Start or join one browser authorization attempt.
 * @param client - caller metadata accepted for Desktop wire compatibility.
 * @param callbackOrigin - browser-accessible loopback origin.
 * @param loginSource - initiating UI accepted for Desktop wire compatibility.
 * @returns state after creating the attempt.
 */
@Remote async startSignIn(client: AccountClientMetadata, callbackOrigin: string, loginSource: 'web' | 'desktop'): Promise<EnterpriseAccountView>

/**
 * Cancel one local attempt.
 * @param attemptId - attempt identity.
 * @returns state after cancellation settles.
 */
@Remote async cancelSignIn(attemptId: SignInAttemptId): Promise<EnterpriseAccountView>

/**
 * Remove the local session and revoke its refresh token best-effort.
 * @param client - caller metadata accepted for Desktop wire compatibility.
 * @returns signed-out state.
 */
@Remote async signOut(client?: AccountClientMetadata): Promise<EnterpriseAccountView>

/**
 * Stream account updates.
 * @param signal - subscription lifetime.
 * @returns initial and subsequent states.
 */
@Remote({ name: 'watch', mode: 'stream' }) async *watch(signal: AbortSignal): AsyncIterable<EnterpriseAccountUpdate>

/**
 * Stream definitive enterprise-session expiry without replay.
 * @param signal - subscription lifetime.
 * @returns expiry notifications observed after subscription.
 */
@Remote({ name: 'watchExpiry', mode: 'stream' }) async *watchExpiry(signal: AbortSignal): AsyncIterable<'session-expired'>
```

Types: [AccountClientMetadata](account.md) · [SignInAttemptId](account.md)

Source: [`packages/downstream/enterprise-account/src/index.ts`](../../packages/downstream/enterprise-account/src/index.ts)

<a id="ctxenterprisemedia--enterprisemedia"></a>

### `ctx.enterpriseMedia` — `EnterpriseMedia`

Host-side generated-media file server.

Source: [`packages/downstream/enterprise-media/src/index.ts`](../../packages/downstream/enterprise-media/src/index.ts)

<a id="ctxenterprisemodelgateway--enterprisemodelgateway"></a>

### `ctx.enterpriseModelGateway` — `EnterpriseModelGateway`

Fetch and refresh the account's model-gateway endpoint, key, and catalog, then provide chat routes plus image and video generation. Tokens and keys stay on the Host; the renderer receives only provider metadata through settings.

```ts cordis-catalog
/**
 * Refresh the gateway endpoint, key, and discovered model catalog.
 * Concurrent callers share one in-flight request.
 * @returns after credentials, the pi-ai provider route, and generation catalog are current.
 */
refresh(): Promise<void>

/**
 * Read the complete validated platform catalog retained by the Host.
 * @returns the current catalog, including non-chat generation models, or undefined before the first success.
 */
getCatalog(): EnterpriseModelCatalog | undefined

/**
 * Generate images with one catalog model and the current account gateway key.
 * @param request - prompt, optional exact image model and provider size, and caller cancellation.
 * @returns the selected model and validated generated image bytes.
 * @throws EnterpriseGatewayError when no image model or gateway key is available, the gateway rejects the
 * request, or a refreshed key is rejected again.
 */
async generateImage(request: GenerateImageRequest): Promise<GenerateImageResult>

/**
 * Edit one or more source images with a catalog image-generation model and the current gateway key.
 * @param request - prompt, source images, optional exact model and provider size, and caller cancellation.
 * @returns the selected model and validated edited image bytes.
 * @throws EnterpriseGatewayError when no image model or gateway key is available, the gateway rejects the
 * request, or a refreshed key is rejected again.
 */
async editImage(request: EditImageRequest): Promise<GenerateImageResult>

/**
 * Generate a video with one catalog model and the current account gateway key.
 * @param request - prompt, optional exact video model, provider size and duration, and caller cancellation.
 * @returns the selected model and the validated completed video.
 * @throws EnterpriseGatewayError when no video model or gateway key is available, the generation fails,
 * times out, or a refreshed key is rejected again.
 */
async generateVideo(request: GenerateVideoRequest): Promise<GenerateVideoResult>

/**
 * Remove this plugin's provider route and account gateway credential.
 * @returns after both removals settle.
 */
async clear(): Promise<void>
```

Source: [`packages/downstream/enterprise-model-gateway/src/index.ts`](../../packages/downstream/enterprise-model-gateway/src/index.ts)

<a id="ctxmerchantreport--merchantreportservice"></a>

### `ctx.merchantReport` — `MerchantReportService`

Host merchant report capability exposed to the Client through generated Remote methods.

```ts cordis-catalog
/**
 * Load all enabled report samples and tenant selection state.
 * @returns the validated report catalog or a typed failure.
 */
@Remote async listReports(): Promise<MerchantReportResult<readonly MerchantReport[]>>

/**
 * Select or unselect one report for the tenant.
 * @param id - report identity.
 * @param selected - whether the report joins the tenant's used reports.
 * @returns the accepted selection represented by `null`, or a typed failure.
 */
@Remote async setReportSelected(id: string, selected: boolean): Promise<MerchantReportResult<null>>

/**
 * Load the current tenant's enabled shops.
 * @returns the validated shop catalog or a typed failure.
 */
@Remote async listShops(): Promise<MerchantReportResult<readonly MerchantShop[]>>

/**
 * Submit one immediate report job.
 * @param request - stable report, shop, parameter, and idempotency values.
 * @returns the accepted job identity and initial state, or a typed failure.
 */
@Remote async submitJob(request: MerchantReportSubmit): Promise<MerchantReportResult<MerchantReportJobAccepted>>

/**
 * Load one page of report jobs.
 * @param request - optional status and page bounds.
 * @returns the validated job page or a typed failure.
 */
@Remote async listJobs(request: MerchantReportJobListRequest): Promise<MerchantReportResult<MerchantReportJobPage>>

/**
 * Load one report job with frozen parameters and available artifacts.
 * @param id - report job identity.
 * @returns the validated job detail or a typed failure.
 */
@Remote async getJob(id: string): Promise<MerchantReportResult<MerchantReportJobDetail>>
```

Source: [`packages/downstream/merchant-report/src/index.ts`](../../packages/downstream/merchant-report/src/index.ts)

<a id="enterprise-account-events"></a>

### `enterprise-account/*` events

<a id="enterprise-accountcredentials-changed--emit"></a>

#### `enterprise-account/credentials-changed` — emit

The stored enterprise access grant or public identity changed. @mode emit

```ts cordis-catalog
/** The stored enterprise access grant or public identity changed. @mode emit */
'enterprise-account/credentials-changed'(): void
```

Source: [`packages/downstream/enterprise-account/src/index.ts`](../../packages/downstream/enterprise-account/src/index.ts)

<a id="enterprise-accountsession-expired--emit"></a>

#### `enterprise-account/session-expired` — emit

The stored enterprise session can no longer be refreshed. @mode emit

```ts cordis-catalog
/** The stored enterprise session can no longer be refreshed. @mode emit */
'enterprise-account/session-expired'(): void
```

Source: [`packages/downstream/enterprise-account/src/index.ts`](../../packages/downstream/enterprise-account/src/index.ts)

<a id="enterprise-accountsigned-out--emit"></a>

#### `enterprise-account/signed-out` — emit

Local enterprise session ended after explicit sign-out or a definitive rejection. @mode emit

```ts cordis-catalog
/** Local enterprise session ended after explicit sign-out or a definitive rejection. @mode emit */
'enterprise-account/signed-out'(): void
```

Source: [`packages/downstream/enterprise-account/src/index.ts`](../../packages/downstream/enterprise-account/src/index.ts)
<!-- END GENERATED cordis-surface -->
