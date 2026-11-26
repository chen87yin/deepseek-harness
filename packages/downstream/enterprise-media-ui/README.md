---
description: "Render enterprise generated images and videos as durable Conversation content."
kind: "package-reference"
---

# @deepseek-ai/dsh-enterprise-media-ui

English | [中文](README.zh.md)

## Summary

Render settled `generate_image` and `generate_video` calls as dedicated Tool rows followed by durable Conversation media. Images open in a lightbox, while videos use authenticated streaming URLs with native playback controls and retry feedback. The downstream plugin also owns the generated-media Conversation node and its image and video child slots.

## Table of Contents

- [Use this package](#use-this-package)
- [Dev Note](#dev-note)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Mount the plugin after the official Conversation and Tool UI in a profile. It registers the keyed `generate_image` and `generate_video` Tool views, the `generated-media` Chat node, and the generated image and video child slots. Video URLs are deployment-relative `/api/enterprise-media` requests; the downstream media Host service verifies the attachment reference and streams its bytes.

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>

<a id="model-experience"></a>
## Model Experience

None; the package renders durable Tool results and does not add prompt or request content.

#### KV Cache effect

None; presentation changes do not alter model requests.

<a id="known-limitations-and-deferred-work"></a>
## Known Limitations and Deferred Work

- **Generated image drag** — generated image cards currently support preview and retry but not the upstream attachment drag action.
