# Enterprise Web and Desktop authentication and model gateway

English | [中文](enterprise-desktop-authentication.zh.md)

## Summary

This reference defines the current integration between one enterprise OIDC issuer, DSH Web and Desktop, and the enterprise model gateway. Desktop admits only an authenticated enterprise account and opens the OIDC sign-in flow. Web reuses a matching Desktop login from the shared operating-system keyring without opening a login page. Both then use the same account-scoped gateway, Session, and storage data. Tokens and gateway keys remain in the operating-system credential manager. Package READMEs own package configuration; this page owns the cross-package flow and backend-facing protocol.

## Table of Contents

- [Scope and components](#scope-and-components)
- [Identity and tenant rules](#identity-and-tenant-rules)
- [OIDC client contract](#oidc-client-contract)
- [Model gateway credentials and catalog](#model-gateway-bootstrap-contract)
- [Token and key lifecycle](#token-and-key-lifecycle)
- [Credential storage and account isolation](#credential-storage-and-account-isolation)
- [Web and Desktop admission and packaging](#desktop-admission-and-packaging)
- [Failure and recovery](#failure-and-recovery)
- [Verification status and remaining work](#verification-status-and-remaining-work)
- [Further Exploration](#further-exploration)
- [Dev Note](#dev-note)

-----

<a id="scope-and-components"></a>
## Scope and components

The deployment uses one enterprise IdP for all customers, while keeping application authentication separate from model access. A tenant contains many accounts, and an account belongs to one tenant. The system has no generic multi-IdP registry and no in-application account switcher.

| Component | Responsibility |
|---|---|
| Enterprise OIDC service | Authenticates tenant accounts and issues access, refresh, and ID tokens |
| `enterprise-account` | Runs discovery, PKCE login, token refresh, UserInfo validation, and safe account state |
| `enterprise-model-gateway` | Exchanges an access token for gateway credentials, projects chat models, and generates images from platform catalog models |
| `credentials-keyring` | Stores references and records in Windows Credential Manager, macOS Keychain, or Linux Secret Service |
| `enterprise-auth-bundle` | Composes authentication, account UI, gateway access, and account-scoped storage for Web and Desktop |
| Profile launcher | Resolves the stored enterprise account scope before Web Session and storage configuration evaluates |
| Desktop shell | Enforces admission, opens the system browser, restarts the Host when the account scope changes, and embeds the OIDC issuer in packaged builds |

```text
System browser -> OIDC authorization endpoint -> 127.0.0.1 callback -> Desktop Host
Desktop Host -> OIDC discovery, token endpoint, UserInfo, and OS keyring
Desktop Host -> enterprise bootstrap and model-catalog -> pi-ai chat projection
Desktop Client <- safe account profile and notices
Web profile launcher -> OS keyring -> account scope -> account-scoped Session and storage
```

Web reads an existing enterprise session only when its stored issuer and client ID match the launch configuration. A missing, mismatched, or unavailable session cannot make Web select another account's storage; an unreadable or malformed record stops startup. Web does not initiate OIDC login or watch account changes.

The access token authorizes bootstrap and the platform model-catalog request. The gateway key authorizes model requests. Neither credential substitutes for the other.

-----

<a id="identity-and-tenant-rules"></a>
## Identity and tenant rules

The verified OIDC `sub` claim is the global business user ID. The service must assign each account a unique `sub`, and it must never reuse a deleted or retired `sub`. The `tenant_id` claim is a separate required value. A tenant ID identifies the data partition, not an account or user. One login session represents one account. To use another account, the user signs out and starts a new browser login; the product does not support changing accounts inside the running workspace. Every business API derives the current user and tenant from the validated access token. It must reject a tenant selected by a request body, query parameter, or header when that value differs from `tenant_id`.

-----

<a id="oidc-client-contract"></a>
## OIDC client contract

The Desktop is a public native OAuth client. It uses Authorization Code with PKCE, exactly one callback request, and a system-browser session.

| Setting | Required value |
|---|---|
| Client ID | `dsh-desktop` by default |
| Client secret | None |
| Redirect host | Exactly `127.0.0.1` |
| Redirect path | Exactly `/oauth/callback` |
| Redirect port | Any dynamic loopback port |
| Authorization grant | `authorization_code` |
| Refresh grant | `refresh_token` |
| PKCE | `S256` only |
| Login scopes | `openid profile email offline_access model_gateway` |
| Prompt | `select_account` |
| ID Token and access Token signing | `RS256` |

The runtime accepts an issuer with a path prefix. Discovery is fetched from `<issuer>/.well-known/openid-configuration`; for example, an issuer ending in `/api` uses `/api/.well-known/openid-configuration`. The bootstrap and model-gateway APIs use the issuer origin separately from OIDC token handling.

### Sign-in flow

1. The Host creates random `state`, `nonce`, PKCE verifier, and S256 challenge values for one attempt.
2. The Host derives `http://127.0.0.1:<port>/oauth/callback` from its active Web server and opens the authorization URL in the system browser.
3. The authorization service authenticates the tenant account, displays account selection, and returns one short-lived code with the original `state`.
4. The Host accepts only one matching `state` and one `code` on the exact callback listener.
5. The Host exchanges the code at the public-client token endpoint with the PKCE verifier and original redirect URI.
6. The Host validates the ID Token signature, issuer, audience, nonce, `sub`, and `tenant_id`.
7. The Host calls UserInfo and requires its `sub` and `tenant_id` to match the ID Token.
8. The Host commits one versioned session record to the keyring and emits a credential change; no token or raw claim reaches the Client.

`prompt=select_account` requires the IdP to offer account selection even when its browser session is still authenticated. It does not require a password on every login. Forcing full authentication every time would require a stricter prompt such as `prompt=login`; the current Desktop sends `select_account`.

### Token endpoint and UserInfo

The authorization-code exchange must return a nonempty access token, `token_type=Bearer`, positive `expires_in`, refresh token, and ID Token. A refresh request sends `grant_type=refresh_token`, `client_id`, and the rotated refresh token. A refresh response may return a new refresh token and ID Token; omitting the refresh token keeps the current one, while omitting the ID Token keeps the stored public identity. If a refresh returns an ID Token, its `sub` and `tenant_id` must equal the stored identity, and its issuer and audience must validate again. UserInfo returns the current profile and must include `sub` and `tenant_id`. The backend may also return `name`, `preferred_username`, `email`, and `picture`. The authorization service's complete endpoint, claim, rotation, revocation, persistence, and backend acceptance contract is owned by [the Java backend protocol](../.agents/notes/proposed/architecture/2026-11-18-enterprise-oidc-java-backend-protocol.md).

-----

<a id="model-gateway-bootstrap-contract"></a>
## Model gateway credentials and catalog

Application login, gateway credentials, and model capabilities use separate requests. Bootstrap remains account-scoped and returns the gateway connection and key. The platform model catalog returns the same capability directory to every authenticated enterprise account.

```http
GET /api/v1/desktop/bootstrap
Authorization: Bearer <oidc-access-token>
Accept: application/json
```

The successful bootstrap response must use this envelope. `code` must be `00000`, `sub` and `tenantId` must equal the authenticated account, and `baseUrl` must be an HTTP(S) URL ending in `/v1` without credentials, query, or fragment.

```json
{
  "code": "00000",
  "message": "success",
  "data": {
    "sub": "global-user-id",
    "tenantId": "tenant-id",
    "modelGateway": {
      "baseUrl": "https://gateway.example.com/v1",
      "apiKey": "gateway-key",
      "expiresAt": "2026-12-01T00:00:00Z",
      "configVersion": "v1"
    }
  }
}
```

The key must contain visible ASCII characters without whitespace. The backend must return a non-null `expiresAt` for automatic renewal; a null value is accepted but disables scheduling. The response must not contain `renewable`. The Host stores the key through its credentials service.

The platform catalog uses a second request with the OIDC access token. It contains no account identity, tenant identity, or gateway credential.

```http
GET /api/v1/desktop/model-catalog
Authorization: Bearer <oidc-access-token>
Accept: application/json
```

```json
{
  "code": "00000",
  "message": "success",
  "data": {
    "modelCatalog": {
      "catalogVersion": "platform-model-catalog-v1",
      "models": [
        {
          "id": "chat-model",
          "name": "Chat Model",
          "selectableInChat": true,
          "capabilities": {
            "chat": true,
            "toolCalling": true,
            "reasoning": true,
            "imageGeneration": false,
            "videoGeneration": false
          },
          "inputModalities": ["text", "image"],
          "outputModalities": ["text"],
          "contextWindow": 131072,
          "maxOutputTokens": 32768,
          "reasoning": {
            "defaultEffort": "medium",
            "efforts": { "off": null, "low": "low", "medium": "medium", "high": "high" }
          }
        },
        {
          "id": "image-model",
          "name": "Image Model",
          "selectableInChat": false,
          "capabilities": {
            "chat": false,
            "toolCalling": false,
            "reasoning": false,
            "imageGeneration": true,
            "videoGeneration": false
          },
          "inputModalities": ["text", "image"],
          "outputModalities": ["image"]
        }
      ]
    }
  }
}
```

The Host retains the complete catalog, including image and video generation models. The chat route receives only models whose `capabilities.chat` and `selectableInChat` values are both true, and maps their context window, output-token capacity, input modalities, and reasoning efforts into the pi-ai profile. A catalog containing only generation models leaves the chat route unregistered.

### Image generation

The model-facing `generate_image` tool selects the first catalog model with `capabilities.imageGeneration` unless its `model` argument names another image-capable model. It posts `model`, `prompt`, and an optional provider-specific `size` to `{modelGateway.baseUrl}/images/generations` with the account gateway key. A response may return `b64_json` or an HTTPS `url`; Desktop validates the image bytes and size, never sends the gateway key to a result URL, refuses redirects, and stores each result as a durable image attachment for replay.

An image request rejected with HTTP 401 refreshes the gateway key once and retries once. Other client errors remain visible as image-generation failures.

### Image editing

The model-facing `generate_image` tool edits a conversation image when its optional `sourcePosition` parameter is present. `sourcePosition` counts backward from the most recent image, so `1` selects the latest. Desktop reads the selected durable attachment and posts `model`, `prompt`, optional `size`, and the source image as multipart data to `{modelGateway.baseUrl}/images/edits`. Edited results use the same response validation, durable attachment storage, and one-time gateway-key refresh as image generation.

### Video generation

The model-facing `generate_video` tool selects the first catalog model with `capabilities.videoGeneration` unless its `model` argument names another video-capable model. It submits `model`, `prompt`, and optional provider `size` and `seconds` to `{modelGateway.baseUrl}/videos`, polls the returned OpenAI Video task at `/videos/{id}`, and downloads `/videos/{id}/content` after `completed`. Desktop validates MP4 or WebM bytes, stores the result as a durable account-scoped file attachment, and exposes it through a native video player in the Tool result. A rejected gateway key receives one refresh and retry; task failure, invalid output, timeout, and caller cancellation remain distinct typed failures.

Both endpoint paths are rooted at the API origin. An issuer path such as `/api` changes OIDC discovery and token URLs, while these paths remain `/api/v1/desktop/bootstrap` and `/api/v1/desktop/model-catalog` on that origin. The OIDC access token never enters a pi-ai model request, and the gateway key never enters an OIDC request. The gateway `/models` endpoint remains available only to older Desktop versions.

-----

<a id="token-and-key-lifecycle"></a>
## Token and key lifecycle

Access Tokens, Refresh Tokens, and model gateway keys have separate refresh triggers and failure behavior.

| Credential | Refresh trigger | Termination behavior |
|---|---|---|
| OIDC access token | Remaining lifetime reaches 30 seconds | Refresh uses one shared request for every concurrent caller |
| OIDC refresh token | Backend rejects it with `invalid_grant`, or two consecutive transient refresh attempts fail | Delete the local session and return Desktop to enterprise login |
| Model gateway key | Remaining lifetime reaches the one-hour renewal window | Re-run bootstrap; catalog refresh remains independent |

One transient OIDC refresh failure schedules one automatic retry after 60 seconds. The same deferred refresh is not retried again before that deadline. A second consecutive transient failure deletes the local session and emits definitive expiry. `invalid_grant` deletes the session immediately without waiting for another retry. Refresh is single-flight, and a rotated token is written as one credential-record update.

The gateway refreshes when credentials change, when the key or catalog deadline is reached, or immediately before a request whose installed data is stale. An access-token rejection from bootstrap or model-catalog forces one same-origin OIDC renewal and retries the failed request. A transient catalog failure retains the last validated catalog while a successful bootstrap can still replace the key.

Key renewal pauses when a bootstrap returned inside the last one-hour window presents the same `expiresAt` as the previous successful bootstrap. Catalog refresh remains scheduled. The account UI receives a localized, non-secret `model-gateway-refresh-paused` notice. A different `expiresAt` outside the renewal window does not count as stalled. `expiresAt=null` also prevents scheduled key renewal, but the current backend contract expects a timestamp and does not produce this pause notice for null.

`B0466` or HTTP 502 marks an upstream renewal failure. The Host waits 60 seconds and retries once; a second failure stops the background retry loop and preserves any previously installed route.

When a model stream fails with `AUTH` before any output, the Host refreshes gateway configuration and requests one retry of the same Agent step. If any output was produced before `AUTH`, the Host does not replay the request. A refresh failure preserves the original model `AUTH` failure.

Sign-out deletes the local refresh token first and attempts backend revocation afterward. Revocation failure does not prevent local sign-out.

-----

<a id="credential-storage-and-account-isolation"></a>
## Credential storage and account isolation

The keyring provider stores each credential reference under `ref:<name>` and each plugin record under `record:<scope>/<id>` in the OS credential manager. Windows uses Credential Manager, macOS uses Keychain, and Linux requires Secret Service without falling back to a non-persistent keyutils store. References may fall back to the launch environment; records never use that fallback. Empty values are rejected.

The Desktop bundle imports an existing version-1 `.credentials.yaml` once. It validates every entry, writes all references and records to the keyring, and removes the plaintext file only after every write succeeds. An unsupported document, unknown top-level field, invalid record, or failed write stops startup rather than deleting unverified credential material. OIDC tokens, gateway keys, cookies, PKCE verifiers, and raw claims must not enter the Client state, persisted Session text, logs, or URLs.

Both Web and Desktop use the shared `record:enterprise-account/session` keyring record. A matching grant yields the account scope `SHA-256(issuer + NUL + userId)`. The bundle places Session JSONL files under `$DSH_HOME/accounts/<scope>/sessions` and JSON storage under `$DSH_HOME/accounts/<scope>/storages`.

Before Web evaluates profile configuration, the profile launcher reads that stored session and validates its issuer and client ID against `DSH_ENTERPRISE_ISSUER` and `DSH_ENTERPRISE_CLIENT_ID`. It sets `DSH_ACCOUNT_SCOPE` only for the Web profile that actually loads the enterprise bundle and only when no explicit scope exists. Web has no login page and no account-change watcher; restart Web after changing the stored account. After Desktop login, the Desktop stops the current Host, starts a replacement Host with the new `DSH_ACCOUNT_SCOPE`, and reloads the Web application when the scope changes. Platform browser preferences are also partitioned by origin and stable account identity.

This bundle does not currently create a distinct full `DSH_HOME` for each account. Shared settings, plugin state, generated Office output, other shared home paths, and user-selected workspace files remain outside the account-scoped Session and storage roots. Deployments that require complete local-machine isolation between customer accounts still need that additional partitioning.

-----

<a id="desktop-admission-and-packaging"></a>
## Web and Desktop admission and packaging

The shipped `desktop` and `web` profiles contain `dsh-base`, `dsh-web-app`, `dsh-enterprise-auth-bundle`, and `dsh-merchant-report-bundle`. The enterprise bundle disables the built-in DeepSeek account UI, account notifications, and account model routes; replaces the file credential provider; adds the enterprise account Remote contribution; mounts the account UI; and connects the model gateway. The merchant-report bundle adds the authenticated report center and requires `DSH_MERCHANT_REPORT_API_BASE`. App-boot upgrades an existing Web profile only when its bundle list exactly matches the former `dsh-base` plus `dsh-web-app` default. Custom Web bundle selections remain unchanged and require explicit installation of the desired bundles.

Enterprise authentication is the only admission route when `DSH_ENTERPRISE_AUTH=1`. API-key presence and later setup cannot admit the workspace in this mode. Development enables the mode explicitly. Packaged non-test builds always enforce enterprise authentication, and a packaged build without an embedded or launch-environment `DSH_ENTERPRISE_ISSUER` fails closed.

Set `DSH_ENTERPRISE_ISSUER` during Windows or macOS packaging to embed `dshEnterpriseIssuer` in the installed application. The packaging validator accepts an HTTPS URL or a loopback HTTP URL without user information, query, or fragment; it preserves a non-root issuer path and removes trailing slashes. Non-loopback HTTP is rejected.

The account launcher shows the current display name and tenant in the Desktop sidebar, polls safe profile data every 30 seconds, and exposes Settings and current-account sign-out only. It shows localized notices for account-load, renewal-pause, and sign-out failures.

-----

<a id="failure-and-recovery"></a>
## Failure and recovery

The Host classifies failures before exposing them to the Client. Transport details and response bodies are not copied into public account state.

| Condition | Client-visible or operation result |
|---|---|
| Invalid callback `state` or missing code | Reject the callback with HTTP 400 and do not exchange |
| Discovery or ID Token validation failure | End the attempt as `protocol` |
| Sign-in attempt times out | End the attempt as `expired` |
| User cancels or closes the attempt | End the attempt as `cancelled` |
| Web stored session has another issuer or client ID | Treat Web as signed out and use the unscoped storage roots |
| Web keyring read or stored-session parsing fails | Stop Web startup instead of selecting another account's storage |
| One transient OIDC refresh failure | Keep the local session and retry once after 60 seconds |
| Two consecutive transient OIDC refresh failures | Delete the local session and return to enterprise login |
| `invalid_grant` refresh response | Delete the local session immediately and return to enterprise login |
| Bootstrap or model-catalog returns `AUTH` | Renew the OIDC access token once and retry the failed request |
| Model-catalog returns a transient `5xx` | Retain the last validated catalog and retry at the next catalog refresh |
| Bootstrap returns `A0312` | Report a missing `model_gateway` scope without exposing the response body |
| Bootstrap returns `B0463` or HTTP 404 | Report that the tenant has no model gateway |
| Model-catalog returns `B0463` or HTTP 404 | Report that the platform model catalog is not provisioned |
| Bootstrap returns `B0462`, `B0471`, or HTTP 403 | Report that the tenant model service is disabled |
| Bootstrap returns `B0476` or an already expired key | Report an expired gateway key |
| Bootstrap returns `B0466` or HTTP 502 | Retry once after 60 seconds, then stop the retry loop |
| Model call returns `AUTH` before output | Refresh credentials and retry the same Agent step once |
| Model call returns `AUTH` after output | Preserve the failure and do not replay the step |

Sign-out and definitive session expiry remove the model gateway key and provider route even when remote revocation fails.

-----

<a id="verification-status-and-remaining-work"></a>
## Verification status and remaining work

The implementation has focused automated coverage for OIDC request construction, token refresh and retry boundaries, same-origin access grants, bootstrap validation, platform-catalog validation, capability projection, generation-only catalogs, image and video request/response validation, video polling and failure mapping, generation-key retry, durable image and file attachment storage, independent catalog refresh, retained-catalog fallback, gateway error mapping, one-hour renewal, unchanged-expiry handling, model `AUTH` recovery, account UI notices, keyring writes, legacy migration, stored-session validation, and pre-boot Web account-scope resolution. A manual integration on 2026-11-24 completed enterprise login and bootstrap, received the same platform catalog for two test accounts, verified the configured `wan3.0-video` model with `selectableInChat=false`, and confirmed that real video submission reached gateway quota validation without account or tenant fields in the catalog. On 2026-12-17, Web startup reusing the same isolated `DSH_HOME` and enterprise issuer as Desktop resolved both Session and storage under the stored account scope and reached readiness without an interactive OIDC login.

Release qualification still requires these external checks:

- Prove on the real IdP that `prompt=select_account` shows account selection and allows a different account after Desktop sign-out.
- Exercise refresh rotation, a reused refresh token, revocation, `invalid_grant`, and `B0466` against the deployed backend.
- Qualify an installed Windows and macOS build, including the embedded issuer and restart-on-account-scope-change behavior.
- Complete the current gaps for a path-prefixed or non-loopback HTTP test issuer in packaging and for full account-level local `DSH_HOME` isolation when the deployment requires it.
- Complete Windows EV signing and macOS signing, notarization, and installed-application acceptance in their target environments.

-----

<a id="further-exploration"></a>
## Further Exploration

- [Enterprise account](../packages/downstream/enterprise-account/README.md) - package configuration, Remote state, and token lifecycle.
- [Enterprise model gateway](../packages/downstream/enterprise-model-gateway/README.md) - bootstrap bridge, pi-ai route, and image/video generation configuration.
- [Model catalog protocol](../.agents/notes/implemented/architecture/2026-11-23-enterprise-model-catalog-protocol.md) - platform catalog fields, generation metadata, and Java backend contract.
- [Enterprise authentication bundle](../packages/downstream/enterprise-auth-bundle/README.md) - Web and Desktop profile composition.
- [Credential keyring](../packages/downstream/credentials-keyring/README.md) - platform credential storage and legacy migration.
- [Java backend protocol](../.agents/notes/proposed/architecture/2026-11-18-enterprise-oidc-java-backend-protocol.md) - server endpoints, token claims, persistence, and error responses.
- [Desktop packaging](../apps/desktop/packaging/README.md) - installer configuration and platform release procedures.
- [Windows signing](../apps/desktop/windows-signing/README.md) - EV hardware signing, timestamping, and operator recovery.

<a id="dev-note"></a>
## Dev Note

None.
