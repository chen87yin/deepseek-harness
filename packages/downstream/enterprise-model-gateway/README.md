---
description: "Connect an authenticated enterprise account to its model gateway, project chat models into pi-ai, and generate images or videos from the platform catalog."
kind: "package-reference"
---

# @deepseek-ai/dsh-enterprise-model-gateway

English | [中文](README.zh.md)

## Summary

Use this package after enterprise OIDC login to obtain the account's model-gateway address and key from bootstrap, then read the platform-wide model catalog. It registers chat-selectable models as one pi-ai route, repairs Agent selections whose recorded provider has no registered adapter, and lets an agent generate images or videos with a catalog generation model. The complete catalog remains in the Host with the OIDC access token and gateway key.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount the package beside the enterprise account provider and the dormant `llm-pi-ai` provider.

### When to choose it

Choose this package for the unified enterprise deployment whose bootstrap endpoint returns the account's OpenAI-compatible gateway and key and whose model-catalog endpoint returns platform model capabilities. Use ordinary pi-ai provider settings when users manage their own endpoints and credentials.

### Minimal configuration

```yaml
- id: enterprise-model-gateway
  name: '@deepseek-ai/dsh-enterprise-model-gateway'
  config:
    apiBaseUrl: https://auth.example.com
```

| Field | Default | Meaning |
|---|---|---|
| `apiBaseUrl` | required | Enterprise API origin serving `/api/v1/desktop/bootstrap` and `/api/v1/desktop/model-catalog` |
| `settingsNamespace` | `llm-pi-ai` | Settings entry that receives the chat provider profile |
| `providerId` | `enterprise-model-gateway` | Stable route shown in model selection |
| `displayName` | `Enterprise Model Gateway` | Provider label |
| `refreshLeadMs` | 1 hour | Remaining key lifetime that starts a background refresh |
| `catalogRefreshIntervalMs` | 1 hour | Interval between platform model-catalog refreshes |
| `retryDelayMs` | 60 seconds | Delay before the one automatic retry of a `B0466` renewal failure |
| `requestTimeoutMs` | 30 seconds | Bootstrap and model-catalog deadline |
| `generationTimeoutMs` | 10 minutes | Image-generation request and result-download deadline |
| `videoGenerationTimeoutMs` | 20 minutes | Complete video submission, polling, and result-download deadline |
| `videoPollIntervalMs` | 2 seconds | Delay between asynchronous video-status requests |

The table above is the authoritative field list for this enterprise-only package.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The plugin requests a same-origin access-token lease from `enterpriseAccount`, calls bootstrap, verifies its `sub` and tenant against the authenticated identity, and calls the platform model-catalog endpoint with the same access token. It retains the complete validated catalog in Host state. It stores the gateway key through `credentials` and writes one OpenAI-compatible chat-provider profile through `settings`, using only models whose `capabilities.chat` and `selectableInChat` values are both true. Context window, output-token capacity, text/image input, and reasoning-effort mappings come from the catalog. The provider profile uses `system` instead of the OpenAI `developer` role because private compatibility gateways may reject the latter. When an Agent is created or provider registration changes, the plugin checks every Session selection whose provider has no registered adapter, preserves the same model id when the enterprise catalog offers it or selects the first chat-selectable model, and records the replacement selection on the Session. Selections whose provider remains registered are left unchanged.

The separate tool-enterprise-media package registers `generate_image` and `generate_video`. Image generation selects the first image-capable catalog model unless the caller names another, posts an OpenAI-compatible request to `/images/generations`, accepts base64 or HTTPS result URLs, validates image bytes and size, and refreshes a rejected gateway key once. The same image-capable catalog and request path support editing through `/images/edits` multipart data when the caller selects a conversation image. Video generation selects the first video-capable catalog model, submits `POST /videos`, polls `GET /videos/{id}`, downloads `GET /videos/{id}/content` after completion, and verifies MP4 or WebM bytes. The tools store results as durable account-scoped attachments. The chat model list still excludes generation models.

A rejected access token forces one OIDC renewal before the failed request retries. A transient catalog failure retains the last validated catalog and refreshes credentials without replacing that catalog. Key renewal stops when a bootstrap inside the renewal window returns the same `expiresAt`; catalog refresh remains scheduled independently. The account UI receives a non-secret renewal-paused notice. `B0466` receives one retry rather than recurring background attempts. Concurrent refreshes share one request. An agent step rejected with `AUTH` before producing output refreshes credentials and requests one retry through the failed-step extension point. Sign-out and definitive session expiry remove the key, route, and retained catalog.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Enterprise account](../enterprise-account/README.md) — owns OIDC identity and same-origin token resolution.
- [Model catalog protocol](../../../.agents/notes/implemented/architecture/2026-11-23-enterprise-model-catalog-protocol.md) — owns the platform catalog fields and Java backend contract.
- [pi-ai adapter](../../llm/llm-pi-ai/README.md) — owns OpenAI-compatible transport and model profiles.
- [Attachments](../../attachment/attachment/README.md) — owns validated durable image storage and model-request versions.
- [Settings](../../settings/settings/README.md) — owns live profile updates.
- [Credentials](../../credentials/credentials/README.md) — owns the account-scoped secret store.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through the Agent model selection it repairs; request assembly and provider adapters own the model-visible request.

#### KV Cache effect

None directly; this package does not alter model messages or tools. Repairing an unroutable provider changes the Session's model selection, so later requests use the new route; catalog refresh alone does not invalidate model request prefix reuse.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Bootstrap is same-origin with the enterprise issuer** — deployments with a separate API origin need an explicit token-audience and allowed-origin contract.
- **Video generation is text-to-video only** — this adapter accepts prompts, optional provider size, and duration; source-image and video-editing requests need later adapters.
- **Generated videos use the OpenAI Video task protocol** — the gateway must expose `POST /videos`, `GET /videos/{id}`, and `GET /videos/{id}/content` for a catalog model marked with `videoGeneration`.
- **The chat route accepts only text and image input** — catalog models marked for chat with audio or video input are rejected as a protocol failure.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
