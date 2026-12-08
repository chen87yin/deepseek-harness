# Agent Note: Enterprise model gateway configuration protocol for the Java backend

Status: rejected — credentials and model catalog were combined in one response.

English | [中文](2026-11-20-enterprise-model-gateway-config-protocol.zh.md)

This proposal is superseded by the unchanged [bootstrap credential flow](../../../../docs/enterprise-desktop-authentication.md) and the separate [model catalog](../../implemented/architecture/2026-11-23-enterprise-model-catalog-protocol.md) contract.

## Problem

The current Desktop flow obtains the enterprise gateway address and key from `/api/v1/desktop/bootstrap`, then calls the gateway's `/models` endpoint directly. That endpoint can advertise chat, image-generation, video-generation, embedding, reranking, speech, and other models with different capabilities.

The gateway model list discloses an id and optional name, but it does not distinguish chat selectable models from generation-only models or supply the metadata needed by the models page and model selector.

The Java backend already owns tenant provisioning, gateway credentials, and model eligibility. It should return the complete approved model catalog with capability metadata, and mark which models belong in the chat selector. Image and video generation models must remain in that catalog for future generation features even while they stay out of the chat model list.

## Proposal

Add an authenticated enterprise API endpoint for the Desktop model-gateway configuration. The endpoint returns the gateway endpoint, short-lived key, lifecycle metadata, configuration version, and the complete ordered model catalog approved for DSH.

Each model declares its input and output modalities, chat, tool-calling, reasoning, image-generation, and video-generation capabilities, chat-selector visibility, context window, maximum output tokens, and reasoning-effort mapping when applicable. The Desktop projects only chat-selectable models into the current pi-ai chat route while retaining the complete catalog for present and future capability adapters. It does not call the gateway's `/models` endpoint for normal configuration.

During migration, the existing bootstrap endpoint and gateway model discovery remain available until every supported Desktop version uses the new endpoint.

## Endpoint

The endpoint is a `GET` request on the enterprise API origin, not under the model gateway's `/v1` path.

```http
GET /api/v1/desktop/model-gateway-config
Authorization: Bearer <oidc-access-token>
Accept: application/json
```

The request has no query parameters or body. The Java service validates the access token as described by the [Java OIDC resource-server contract](../../proposed/architecture/2026-11-18-enterprise-oidc-java-backend-protocol.md), derives the account from `sub`, derives the tenant from `tenant_id`, and requires the `model_gateway` scope.

The endpoint must return `Cache-Control: no-store` and `Pragma: no-cache`.

## Success response

A successful response uses the existing enterprise API envelope.

```json
{
  "code": "00000",
  "message": "success",
  "data": {
    "sub": "990000000000000003",
    "tenantId": "2123641413135507457",
    "modelGateway": {
      "baseUrl": "https://gateway.example.com/v1",
      "apiKey": "gateway-key",
      "expiresAt": "2026-11-29T16:00:00Z",
      "renewable": true,
      "configVersion": "tenant-model-policy-v1",
      "models": [
        {
          "id": "deepseek-v4-flash",
          "name": "DeepSeek V4 Flash",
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
            "efforts": {
              "off": null,
              "low": "low",
              "medium": "medium",
              "high": "high"
            }
          }
        },
        {
          "id": "image-generation-model",
          "name": "Image Generation Model",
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
        },
        {
          "id": "video-generation-model",
          "name": "Video Generation Model",
          "selectableInChat": false,
          "capabilities": {
            "chat": false,
            "toolCalling": false,
            "reasoning": false,
            "imageGeneration": false,
            "videoGeneration": true
          },
          "inputModalities": ["text", "image"],
          "outputModalities": ["video"]
        }
      ]
    }
  }
}
```

`baseUrl`, `apiKey`, `expiresAt`, `renewable`, `configVersion`, and `models` stay under `data.modelGateway` because they form one provider configuration. `sub` and `tenantId` stay outside that object because they are authorization facts. The endpoint must not split connection credentials into separate top-level fields or a second response.

| Field | Required | Type | Rule |
|---|---|---|---|
| `code` | Yes | string | `00000` on success |
| `message` | Yes | string | Non-secret human-readable status |
| `data.sub` | Yes | string | Must equal the authenticated access-token `sub` |
| `data.tenantId` | Yes | string | Must equal the authenticated access-token `tenant_id` |
| `data.modelGateway.baseUrl` | Yes | string | HTTP(S) URL ending in `/v1`, without credentials, query, or fragment |
| `data.modelGateway.apiKey` | Yes | string | Nonempty visible ASCII without whitespace |
| `data.modelGateway.expiresAt` | Yes | string | RFC 3339 timestamp with timezone, normally UTC `Z` |
| `data.modelGateway.renewable` | Yes | boolean | Whether a later call can issue a key with a later expiry |
| `data.modelGateway.configVersion` | Yes | string | Nonempty opaque version changed when the effective model configuration changes |
| `data.modelGateway.models` | Yes | array | Ordered, unique, nonempty list containing 1 to 1,000 gateway model IDs |
| `models[].id` | Yes | string | Exact model ID accepted by the returned gateway `baseUrl` |
| `models[].name` | No | string | Display name; omit it to let the Desktop display the id |
| `models[].selectableInChat` | Yes | boolean | Whether the current chat model selector may show this model |
| `models[].capabilities` | Yes | object | Capability flags for `chat`, `toolCalling`, `reasoning`, `imageGeneration`, and `videoGeneration` |
| `models[].inputModalities` | Yes | string[] | Unique nonempty subset of `text`, `image`, `audio`, and `video` |
| `models[].outputModalities` | Yes | string[] | Unique nonempty subset of `text`, `image`, `audio`, and `video` |
| `models[].contextWindow` | When `capabilities.chat` | integer | Positive maximum combined request and response context |
| `models[].maxOutputTokens` | When `capabilities.chat` | integer | Positive maximum output-token capability |
| `models[].reasoning` | When `capabilities.reasoning` | object | Default effort and selectable effort-to-wire-value mapping |
| `models[].reasoning.defaultEffort` | When `reasoning` is present | string | One key from `reasoning.efforts` |
| `models[].reasoning.efforts` | When `reasoning` is present | object | At least one level; each value is its wire spelling or `null` for omission |

The Desktop must validate `sub` and `tenantId` against its authenticated identity and reject a mismatch before storing the gateway key or replacing the provider route.

The `apiKey` belongs to the Desktop Host. It must not enter the renderer, Session history, logs, analytics, or URLs.

## Model visibility policy

The Java backend must choose the model catalog from an explicit tenant or deployment allowlist, or from trusted model capability metadata. It must not classify models by display-name keywords.

The catalog must include the image-generation and video-generation models that DSH will expose through future generation features. The backend may omit models that DSH has no current or planned adapter for, such as unrelated embedding, reranking, moderation, or OCR models.

`selectableInChat` is independent from `capabilities.chat`. The current model selector shows a model only when both values are true. The Desktop registers the chat route only from that intersection, but it retains the complete catalog so future image and video generation features can select models by `imageGeneration` or `videoGeneration`.

`inputModalities` and `outputModalities` describe the model itself. A vision-capable chat model can list image input and text output; an image-generation model can list text or image input and image output; a video-generation model can list image input and video output.

The reasoning block describes the model's selectable reasoning efforts. The current pi-ai route uses the effort keys and wire spellings directly; a model without reasoning omits the block and sets `capabilities.reasoning` to false.

The Java service must preserve the intended catalog order. Desktop uses the response order after duplicate validation.

An account with a provisioned gateway but no model intended for DSH returns the existing not-provisioned business failure rather than a successful empty list.

## Key lifecycle

The endpoint returns the current usable gateway key and its exact expiry. A call must not return an already expired key.

When the current key is still valid and outside the renewal window, repeated calls may return the same key. When renewal is required, the Java service mints or activates the replacement key atomically and returns its later `expiresAt`.

The Desktop refreshes one hour before `expiresAt` by default. Concurrent Desktop refreshes share one request, so the Java service should still serialize replacement under concurrent calls and never return two incompatible active keys for the same account.

`renewable=false` means the key is capped by a tenant or deployment deadline. The Desktop stores the key, stops automatic renewal, and displays a non-secret pause notice.

The backend must change `configVersion` whenever the effective model list, display metadata, gateway URL, or model eligibility policy changes. A key-only rotation does not require a visible model change.

## Failure responses

Business failures use a non-2xx HTTP status and a JSON body with a non-secret `code` and `message`. The Desktop maps the following codes to recovery actions.

| HTTP status | Code | Meaning | Desktop action |
|---|---|---|---|
| `401` | Any | Access token missing, invalid, or expired | Renew the OIDC access token once, then retry once |
| `403` | `A0312` | Access token lacks `model_gateway` scope | Report the scope failure without exposing the response body |
| `403` | `B0471` | Account or tenant model service is disabled | Report disabled service |
| `404` | `B0463` | Gateway or eligible model list is not provisioned | Report not provisioned |
| `409` | `B0475` | Enterprise tenant expired | Sign out the enterprise account |
| `409` | `B0476` | Minted key is already expired | Retry one configuration request |
| `409` | `B0462` | Model gateway is disabled | Report disabled gateway |
| `502` | `B0466` | Upstream key renewal failed | Wait 60 seconds, retry once, then stop the retry loop |

The error body must not contain access tokens, gateway keys, passwords, upstream response bodies, stack traces, or raw claims.

## Client behavior

The Desktop calls the endpoint at startup after authentication, when account credentials change, before a request whose installed route is stale, and at the configured renewal deadline.

The target implementation stores `apiKey` in the account-scoped credential record and retains the complete validated model catalog in Host state for current and future capability adapters.

For the chat-capable pi-ai route, the Desktop projects only models whose `capabilities.chat` and `selectableInChat` values are both true. It maps `contextWindow`, `maxOutputTokens`, input modalities, and `reasoning.efforts` into the model profile. Models with either chat value false never appear in the chat model selector.

The Desktop removes the chat provider route when no chat-selectable model remains. A catalog containing only image or video generation models remains valid and available to their future adapters; it does not publish an empty chat provider.

The Desktop must replace the chat route atomically after the response validates. It logs `configVersion` changes but never logs the key.

## Compatibility with bootstrap

The new endpoint is the canonical configuration interface. Version `v1` is fixed by the URL path.

Existing Desktop versions continue to use `/api/v1/desktop/bootstrap` and then the gateway `/models` endpoint. The backend must preserve that legacy response unchanged until the minimum supported Desktop version consumes `model-gateway-config`.

The legacy bootstrap and the new configuration endpoint must read the same account configuration service and return the same active gateway URL, key, expiry, renewal state, and configuration version. Calling either endpoint must not create a second incompatible key family.

The new Desktop client calls only `model-gateway-config`; it does not call bootstrap and does not call the gateway `/models` endpoint for configuration.

After the minimum supported Desktop version uses the new endpoint, the backend can remove bootstrap. During overlap, bootstrap may return `Deprecation: true`, a `Sunset` date when one is committed, and `Link: </api/v1/desktop/model-gateway-config>; rel="successor-version"`.

The new endpoint uses the same `model_gateway` scope and access-token audience as bootstrap. It does not issue a second authentication session and does not make the OIDC access token a model credential.

## Alternatives considered

- **Filter chat model IDs in the Desktop and omit image and video models.** This prevents later generation features from using the same authoritative catalog and repeats model policy in each client.
- **Filter by model-name prefixes or keywords.** Image and video names are not a stable protocol vocabulary, so this would expose new model families by default and misclassify renamed chat models.
- **Trust the gateway `/models` response to contain enough metadata.** The current gateway catalog serves multiple model tasks, and its OpenAI-compatible response does not supply this conversation's capability metadata.
- **Return separate endpoints for chat, image, and video models.** Separate endpoints duplicate credentials, versioning, and refresh behavior while making cross-capability models difficult to describe consistently.
- **Return only a chat allowlist and add generation metadata later.** This would force a second wire migration and prevent the first version from retaining future image and video models.

## Acceptance criteria

- An unauthenticated request, a token without `model_gateway`, an inactive account, and an inactive tenant return the defined failure without exposing credentials.
- A valid request returns a valid gateway URL, nonempty key, future expiry, renewal flag, configuration version, and 1 to 1,000 unique models with complete capability metadata.
- The response includes approved image-generation and video-generation models with `selectableInChat=false`, and includes chat models with chat-selector visibility explicitly declared.
- Chat-capable models include positive `contextWindow` and `maxOutputTokens`; reasoning models include a default effort and valid effort-to-wire-value mapping.
- Repeated requests return a currently valid key; renewal is atomic under concurrent calls.
- `configVersion` changes whenever the effective model list changes.
- Legacy bootstrap and the new endpoint return the same current key and configuration version during the compatibility period.
- Response headers prohibit caching, and logs and errors contain no raw key or access token.
- A Desktop implementation using this endpoint registers only chat-selectable models in the chat route, retains the complete catalog, and does not call the gateway `/models` endpoint for configuration.
- A successful key rotation replaces the old key without exposing either key to the renderer.

## Risks

The Java backend becomes the source of truth for model eligibility. A missing allowlist entry hides a valid model, so operators need an auditable tenant configuration and an update procedure.

Returning the key in a JSON response requires TLS, no-store caching, strict log redaction, and a Host-only Desktop credential store.

If old Desktop versions remain supported, the backend must maintain both the bootstrap-plus-`/models` flow and the new configuration endpoint until the compatibility window closes.

The endpoint declares capability metadata but does not yet define generation request or response protocols. Image and video models remain catalog entries until their adapters are specified.

A backend that marks an unsuitable model as chat selectable can still break agent turns. Capability metadata and selector visibility therefore require review against actual gateway behavior.
