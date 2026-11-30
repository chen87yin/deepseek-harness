# Agent Note: Enterprise model catalog protocol for the Java backend

Status: implemented

English | [中文](2026-11-23-enterprise-model-catalog-protocol.zh.md)

## Problem

The gateway `/models` response identifies models but does not provide the model capabilities required by DSH. It cannot tell Desktop which models support chat, tools, reasoning, image generation, or video generation, and it does not supply chat-selector visibility, context capacity, output-token capacity, or reasoning-effort mappings.

The model catalog must include image-generation models for the active image tool and video-generation models reserved for a later feature while keeping both out of the chat model selector. This is different from the model gateway credential lifecycle: catalog changes must be able to reach Desktop without rotating the gateway key.

The catalog is platform-wide. Every active enterprise account reads the same model IDs and capability metadata, and the catalog response is not derived from `sub` or `tenant_id`.

## Decision

The enterprise API exposes an authenticated endpoint that returns the platform's complete approved model catalog and catalog version. It returns no gateway URL, API key, key-expiry, account, or tenant information.

Each model describes its capabilities, input and output modalities, chat-selector visibility, context window, maximum output tokens, and reasoning-effort mapping when applicable. Desktop retains the complete catalog and projects only chat-selectable models into the current pi-ai chat route.

The existing [bootstrap flow](../../../../docs/enterprise-desktop-authentication.md) remains unchanged and continues to own the gateway connection and key lifecycle.

## Endpoint

The endpoint is a `GET` request on the enterprise API origin.

```http
GET /api/v1/desktop/model-catalog
Authorization: Bearer <oidc-access-token>
Accept: application/json
```

The request has no query parameters or body. The Java service validates the access token as described by the [Java OIDC resource-server contract](../../proposed/architecture/2026-11-18-enterprise-oidc-java-backend-protocol.md) and requires the `model_gateway` scope.

The service must not filter the catalog by `sub` or `tenant_id`, and the response must not repeat those claims. Authentication admits the platform catalog; it does not select a tenant-specific catalog.

The endpoint must return `Cache-Control: no-store` and `Pragma: no-cache`.

## Success response

A successful response uses the existing enterprise API envelope.

```json
{
  "code": "00000",
  "message": "success",
  "data": {
    "modelCatalog": {
      "catalogVersion": "platform-model-catalog-v1",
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

| Field | Required | Type | Rule |
|---|---|---|---|
| `code` | Yes | string | `00000` on success |
| `message` | Yes | string | Non-secret human-readable status |
| `data.modelCatalog.catalogVersion` | Yes | string | Nonempty opaque version changed when the catalog or model metadata changes |
| `data.modelCatalog.models` | Yes | array | Ordered, unique, nonempty list containing 1 to 1,000 models |
| `models[].id` | Yes | string | Exact model ID accepted by the platform gateway |
| `models[].name` | No | string | Display name; omit it to let the Desktop display the id |
| `models[].selectableInChat` | Yes | boolean | Whether the current chat model selector may show this model |
| `models[].capabilities` | Yes | object | Required boolean flags named `chat`, `toolCalling`, `reasoning`, `imageGeneration`, and `videoGeneration` |
| `models[].inputModalities` | Yes | string[] | Unique nonempty subset of `text`, `image`, `audio`, and `video` |
| `models[].outputModalities` | Yes | string[] | Unique nonempty subset of `text`, `image`, `audio`, and `video` |
| `models[].contextWindow` | When `capabilities.chat` | integer | Positive maximum combined request and response context |
| `models[].maxOutputTokens` | When `capabilities.chat` | integer | Positive maximum output-token capability |
| `models[].reasoning` | When `capabilities.reasoning` | object | Default effort and selectable effort-to-wire-value mapping |
| `models[].reasoning.defaultEffort` | When `reasoning` is present | string | One key from `reasoning.efforts` |
| `models[].reasoning.efforts` | When `reasoning` is present | object | At least one level; each value is its wire spelling or `null` for omission |

The response must not contain `sub`, `tenantId`, any other account or tenant identity, `baseUrl`, `apiKey`, or `expiresAt`.

The Desktop accepts the catalog after authenticating the platform response; it does not correlate catalog entries with an account or tenant.

## Model policy

The Java backend must choose one platform-wide catalog from an explicit deployment allowlist or trusted model capability metadata. It must not classify models by display-name keywords or derive the catalog from the caller's `sub` or `tenant_id`.

Every model in the catalog must be available to every active enterprise account that can obtain gateway credentials. A model provisioned for only some customers does not enter this platform catalog.

The catalog must include the image-generation and video-generation models that DSH exposes through its media tools. The backend may omit models that DSH has no adapter for, such as unrelated embedding, reranking, moderation, or OCR models.

`selectableInChat` is independent from `capabilities.chat`. The current model selector shows a model only when both values are true. The Desktop registers the chat route only from that intersection. `generate_image`, including conversation-image editing, selects models by `imageGeneration`; `generate_video` selects by `videoGeneration`.

`inputModalities` and `outputModalities` describe the model itself. A vision-capable chat model can list image input and text output; an image-generation model can list text or image input and image output; a video-generation model can list image input and video output.

The reasoning block describes the model's selectable reasoning efforts. The current pi-ai route uses the effort keys and wire spellings directly; a model without reasoning omits the block and sets `capabilities.reasoning` to false.

The Java service must preserve the intended platform display order. Desktop uses the response order after duplicate validation.

A platform with no model intended for DSH returns the existing not-provisioned business failure rather than a successful empty list.

## Catalog lifecycle

The endpoint returns the complete effective platform catalog. It does not mint or rotate the model-gateway key, and its contents do not vary by account or tenant.

The backend must change `catalogVersion` whenever a model is added, removed, reordered, or changes display metadata, capabilities, modalities, context capacity, output capacity, or reasoning efforts.

The Desktop may refresh the catalog independently from credentials. A catalog response without a changed `catalogVersion` can reuse the prior validated catalog.

## Failure responses

Business failures use a non-2xx HTTP status and a JSON body with a non-secret `code` and `message`. The Desktop maps the following codes to recovery actions.

| HTTP status | Code | Meaning | Desktop action |
|---|---|---|---|
| `401` | Any | Access token missing, invalid, or expired | Renew the OIDC access token once, then retry once |
| `403` | `A0312` | Access token lacks `model_gateway` scope | Report the scope failure without exposing the response body |
| `404` | `B0463` | Platform model catalog is not provisioned | Report not provisioned |
| `5xx` | Any | Catalog is temporarily unavailable | Retain the last validated catalog and retry on the next scheduled refresh |

The error body must not contain access tokens, gateway keys, passwords, upstream response bodies, stack traces, or raw claims.

## Client behavior

The Desktop calls the endpoint at startup after authentication, when account credentials change, and on its catalog-refresh schedule.

The Desktop continues to obtain gateway credentials through the unchanged bootstrap response and applies its existing key-renewal behavior. The catalog request does not mint or rotate the key.

The gateway validates the complete platform catalog and retains it in Host state. The same service generates images from image-capable entries and videos from video-capable entries. It does not correlate the catalog with bootstrap by `sub` or `tenantId`.

For the chat-capable pi-ai route, the Desktop projects only models whose `capabilities.chat` and `selectableInChat` values are both true. It maps `contextWindow`, `maxOutputTokens`, input modalities, and `reasoning.efforts` into the model profile. Models with either chat value false never appear in the chat model selector.

The Desktop removes the chat provider route when no chat-selectable model remains. A catalog containing only image or video generation models remains valid and available to the media tools; it does not publish an empty chat provider.

The Desktop replaces the chat route atomically after the response validates. It logs `catalogVersion` changes but never logs credentials.

The gateway refreshes the catalog after `catalogRefreshIntervalMs`, which defaults to one hour. A transient catalog failure retains the last validated catalog while credentials still refresh. A response with a changed catalog version logs the version change and replaces the chat projection.

## Compatibility with legacy model discovery

The new endpoint is the canonical catalog interface. Version `v1` is fixed by the URL path.

Existing Desktop versions continue to use `/api/v1/desktop/bootstrap` and the gateway `/models` endpoint. The backend must preserve that flow unchanged.

The new Desktop client continues to call `/api/v1/desktop/bootstrap` for the account's `baseUrl`, `apiKey`, `expiresAt`, and existing `configVersion`, then calls the platform-wide `model-catalog` for the authoritative model catalog and `catalogVersion`. Image generation uses `/images/generations`; video generation uses the OpenAI Video task routes `/videos`, `/videos/{id}`, and `/videos/{id}/content`. Desktop does not call the gateway `/models` endpoint for configuration.

The bootstrap response schema remains unchanged. New Desktop treats its `configVersion` as compatibility metadata and uses `catalogVersion` from this endpoint for model-catalog changes.

The legacy gateway `/models` endpoint remains available for older clients and for diagnostics outside the Desktop configuration flow.

## Alternatives considered

- **Keep the gateway `/models` list and infer chat visibility in Desktop.** The endpoint lacks capability metadata and chat-selector policy, so inference from names would fail open for new models.
- **Return only chat models and omit image and video generation models.** This blocks later generation features from reusing one platform-approved catalog.
- **Combine catalog data with gateway credentials in the new endpoint or change bootstrap.** This couples model metadata changes to key rotation and changes a response that older clients already consume. Bootstrap remains unchanged.
- **Add a new credentials endpoint.** The existing bootstrap already owns the required credential contract, so a second credential endpoint adds migration and key-consistency risk without a new capability.
- **Return a tenant-specific model catalog.** This duplicates a platform catalog for every tenant and makes model IDs and capabilities drift across customers. Credentials remain account-scoped; model capabilities remain platform-scoped.
- **Return separate chat, image, and video catalogs.** Separate catalogs duplicate identity, versioning, and capability metadata and make cross-capability models ambiguous.
- **Use `selectableInChat` without capability flags.** A visibility flag alone cannot route tools, reasoning, image generation, or video generation.

## Verification

- Production gateway tests cover directory parsing, capability validation, duplicate IDs, chat projection, image-only catalogs, image request and response validation, image attachment storage, image-key retry, independent catalog refresh, retained-catalog fallback, OIDC renewal, and account cleanup.
- On 2026-11-24, two enterprise test accounts received the same `catalogVersion` and model catalog from the deployed endpoint. The response contained two chat models and one image-generation model, no account or tenant identity, and no gateway credential fields.
- `/api/v1/desktop/bootstrap` retains its existing schema and continues to return gateway credentials.
- The Desktop registers only chat-selectable models in the chat route, generates images and videos through the catalog and gateway key, stores both results as attachments, and does not call the gateway `/models` endpoint for configuration.

## Consequences

The Java backend becomes the platform-wide source of truth for model eligibility and capability metadata. Missing or incorrect metadata can hide a valid model, show an unusable chat model, or route an image or future video request to the wrong model.

Because the catalog is shared, a model unavailable to one customer must not be listed. Tenant-specific model availability needs a separate product decision and protocol.

Image generation uses the OpenAI-compatible `POST /images/generations` request with base64 or HTTPS URL results. Video generation submits `POST /videos`, polls `GET /videos/{id}`, and downloads `GET /videos/{id}/content`, accepting only validated MP4 or WebM output.

The new flow uses account-scoped bootstrap and platform-wide `model-catalog` as two requests. The Desktop must tolerate independent credential and catalog refresh timing without expecting identity fields in the catalog response.
