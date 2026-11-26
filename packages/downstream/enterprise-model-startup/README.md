---
description: "Synchronize the enterprise model gateway once during profile startup with bounded, nonfatal diagnostics."
kind: "package-reference"
---

# @deepseek-ai/dsh-enterprise-model-startup

English | [中文](README.zh.md)

## Summary

Synchronize the enterprise model gateway after its Host services mount, using bounded retries and append-only diagnostics. A cold start without an account scope returns immediately. Later login and account-scope restarts run the same synchronization against the new Host process.

## Table of Contents

- [Use this package](#use-this-package)
- [Dev Note](#dev-note)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Mount the row after `@deepseek-ai/dsh-enterprise-model-gateway`. The plugin injects `enterpriseModelGateway` and `llm`, retries provider projection with bounded delays, and records `profiles/desktop/logs/desktop-model-startup.jsonl`. Synchronization failures are warnings; they do not abort the profile.

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>

<a id="model-experience"></a>
## Model Experience

Indirectly, by making the signed-in enterprise provider and catalog available before the first model selection.

#### KV Cache effect

None; the plugin does not modify prompt or request content.

<a id="known-limitations-and-deferred-work"></a>
## Known Limitations and Deferred Work

- **Diagnostics are process-local** — the JSONL file records one startup run and does not aggregate failures across Host generations.
