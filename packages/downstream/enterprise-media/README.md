---
description: "Stream durable enterprise generated videos to an authenticated browser with byte-range support and without base64 transport."
kind: "package-reference"
---

# @deepseek-ai/dsh-enterprise-media

English | [中文](README.zh.md)

## Summary

Use this package to serve generated video attachments to the authenticated Web or Desktop client. It returns file bytes directly through a Connection Fetch route, supports browser byte-range requests, and avoids loading the complete video into a base64 string.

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

Mount this package in the enterprise Desktop profile after the attachment provider and Connection service.

### Minimal configuration

```yaml
- id: enterprise-media
  name: '@deepseek-ai/dsh-enterprise-media'
  config:
    maxBytes: 536870912
```

`maxBytes` is the largest complete generated video accepted by the route. The route emits streaming responses and does not allocate a request-sized base64 string.

### Route

The client uses the authenticated URL `/api/enterprise-media?id=...&name=...&bytes=...&mediaType=...`. The route accepts `GET` and `HEAD`; `GET` supports one `bytes=start-end` or `bytes=start-` range and responds with `206 Partial Content`.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The Host service injects `ctx.attachments` and registers an exact `ctx.connection.fetch` route. It validates the attachment id, media metadata, byte count, and requested range before reading. The response body pulls bounded chunks from `AttachmentStore.readFileStream()` and writes them into a `ReadableStream`; it never collects all chunks or converts the video to base64. HEAD returns metadata only. The route is owner-only through Connection admission.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Enterprise media tool](../tool-enterprise-media/README.md) — creates and stores generated images and videos.
- [Attachments](../../attachment/attachment/README.md) — owns durable verbatim file storage and bounded reads.
- [Connection](../../client/connection/README.md) — owns authenticated Fetch routes and browser peers.

-----

<a id="model-experience"></a>
## Model Experience

### Generated video route

#### What the model sees

Nothing. The `/api/enterprise-media` route serves an already-generated attachment to the browser and contributes no prompt section or tool schema.

#### Token effect

None; video bytes are not added to model requests.

#### KV Cache effect

None; it neither assembles nor changes model requests.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Owner route** — exact Connection routes admit the owner Peer. A deployment that needs per-Session attachment authorization must add that resource check or a short-lived opaque token before exposing the route outside its current deployment model.
- **Single byte range** — the route supports one forward byte range. Multipart ranges and suffix-only ranges are not implemented.
- **Provider requirement** — the mounted attachment provider must implement streamed verbatim file reads.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
