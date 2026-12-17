---
description: "Authenticate DSH Desktop through one enterprise OIDC issuer and reuse the stored account in Web."
kind: "package-reference"
---

# @deepseek-ai/dsh-enterprise-account

English | [中文](README.zh.md)

## Summary

Sign in to DSH Desktop with an enterprise OIDC account and reuse that session in DSH Web. The Host performs discovery, Authorization Code with PKCE, token refresh, UserInfo validation, and stored-account scope resolution; the Client receives only safe account state.

## Table of Contents

- [Use this package](#use-this-package)
- [Configuration](#configuration)
- [Dev Note](#dev-note)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

The default `desktop` and `web` profiles load this service through `@deepseek-ai/dsh-enterprise-auth-bundle`. Desktop opens the OIDC sign-in flow; Web reuses a matching session already stored in the shared OS credential manager without opening a login page, then uses the same account-scoped Session and storage roots. Restart Web after changing the stored account.

Mount `@deepseek-ai/dsh-enterprise-account` in a custom profile after disabling `deepseek-account` and `ui-settings-account`. Set `DSH_ENTERPRISE_AUTH=1` for the Desktop process so the native welcome flow uses the `enterpriseAccount` Remote surface and removes API-key and later-setup admission.

The service uses the OIDC `sub` claim as `userId` and requires a separate `tenant_id` claim. It stores access and refresh tokens as one owner-scoped grant record, uses that grant only when its issuer and client ID match the current configuration, and publishes no token or raw claim through Remote.

<a id="configuration"></a>
## Configuration

| Field | Default | Meaning |
|---|---|---|
| `issuer` | required | Exact OIDC issuer and discovery base, including any deployment path |
| `clientId` | `dsh-desktop` | Public Desktop OIDC client ID |
| `scopes` | `openid profile email offline_access` | Requested scopes |
| `refreshRetryDelayMs` | `60000` | Delay before retrying one transient token-refresh failure |
| `requestTimeoutMs` | `30000` | Per-request deadline |
| `attemptTimeoutMs` | `600000` | Entire interactive sign-in deadline |

The authorization service must accept dynamic `127.0.0.1` ports at `/oauth/callback`, PKCE `S256`, `prompt=select_account`, `RS256` ID Tokens, and public-client token exchange.

Token refresh is single-flight. One transient refresh failure is retried after `refreshRetryDelayMs`; a second consecutive transient failure clears the local session and returns Desktop to enterprise sign-in. A definitive `invalid_grant` rejection clears the session immediately.

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>

## Model Experience

None, as enterprise authentication supplies account identity and model-route selection but no model-visible input.

#### KV Cache effect

None; enterprise account state does not modify model request prefixes.

## Known Limitations and Deferred Work

- **Remote access-token revocation is not supported** — access-token lifetime bounds server-side rejection after account or tenant disablement.
- **Changing the stored account requires restarting Web** — Web resolves the account scope at startup and does not watch credential changes.
