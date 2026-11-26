---
description: "Give enterprise Desktop agents image generation and editing plus video generation, backed by platform catalog models, the current gateway key, and durable conversation attachments."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-enterprise-media

English | [中文](README.zh.md)

## Summary

Use this package with the enterprise model gateway when authenticated agents should create images, edit an image from the conversation, or create short videos from text prompts. It chooses a capable platform model, stores each result as a durable attachment, and makes the generated media available in the current conversation. Chat model selection remains separate from media generation.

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

Mount this package after the enterprise model gateway when agents need image generation or editing, or video generation.

### When to choose it

Choose it when `generate_image` or `generate_video` should use the platform catalog and account gateway key managed by `enterprise-model-gateway`. `generate_image` creates a new image when `sourcePosition` is absent and edits a conversation image when it is present. Each tool remains available independently and fails with `MEDIA_MODEL_UNAVAILABLE` when the catalog has no model for its capability.

### Minimal configuration

```yaml
- id: tool-enterprise-media
  name: '@deepseek-ai/dsh-tool-enterprise-media'
```

This package accepts no configuration fields.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The Host tools validate their prompts, optional model, optional provider size, and video duration. `generate_image` calls `enterpriseModelGateway.generateImage()` for a new image. With `sourcePosition`, it reads the selected image from derived conversation messages, calls `enterpriseModelGateway.editImage()`, and stores either output through `attachments.saveImages()`. Video generation calls `enterpriseModelGateway.generateVideo()`, waits for the asynchronous gateway task, stores the completed MP4 or WebM through `attachments.saveFile()`, and emits a durable file block. Metadata preserves the model, prompt, task facts, and video reference for replay.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Enterprise model gateway](../enterprise-model-gateway/README.md) — owns catalog selection, gateway credentials, generation requests, video polling, and response validation.
- [Attachments](../../attachment/attachment/README.md) — owns durable image validation and verbatim file storage.
- [Tools](../../core/tools/README.md) — owns model-facing schema validation and execution.

-----

<a id="model-experience"></a>
## Model Experience

### `generate_image` tool

#### What the model sees

The generated [`generate_image` schema](../../../docs/tool-catalog.md#deepseek-aidsh-tool-enterprise-media), followed by the prompt, optional size, and one image block per result. `sourcePosition` selects an existing conversation image to edit.

#### Token effect

Conditional: the schema consumes prompt tokens when visible. Every invocation appends its arguments and result to model history; returned images consume image-input tokens when the next request accepts images.

#### KV Cache effect

Append-only after a tool call. New arguments and images can invalidate provider prefix reuse from that point; a catalog refresh does not rewrite earlier messages.

### `generate_video` tool

#### What the model sees

The generated [`generate_video` schema](../../../docs/tool-catalog.md#deepseek-aidsh-tool-enterprise-media), followed by the prompt, optional size and duration, and one durable file block for the completed video. The model-facing description directs video and animation requests to this tool, including requests that name a catalog model or duration, instead of answering that video generation is unavailable.

#### Token effect

Conditional: the schema consumes prompt tokens when visible. Each invocation appends its arguments and result to model history; video bytes remain attachment-backed and are not sent as video model input.

#### KV Cache effect

Append-only after a tool call. New arguments and result text can invalidate provider prefix reuse from that point; a catalog refresh does not rewrite earlier messages.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Image editing is prompt-only** — `generate_image` sends one selected conversation image and a text instruction when `sourcePosition` is present; masks and multi-image composition are not exposed.
- **Video generation is text-to-video only** — prompts plus optional provider size and duration are supported; source-image and video-editing flows need later adapters.
- **Generation availability follows the platform catalog** — a tool without a model for its capability fails with `MEDIA_MODEL_UNAVAILABLE`.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
