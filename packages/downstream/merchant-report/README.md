---
description: "Call the merchant report API with the current enterprise tenant and expose typed report, shop, job, and artifact results to the Client."
kind: "package-reference"
---

# @deepseek-ai/dsh-merchant-report

English | [中文](README.zh.md)

## Summary

Use this package to load merchant report samples, change the tenant's shared report selection, submit immediate report jobs, read generated artifacts, and materialize one artifact into the current Session's workspace for a conversation reference. It keeps the enterprise access token in the Host and returns typed, validated results to the browser. The package does not schedule reports or execute RPA work itself.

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

Mount the package beside the enterprise account service. The Host half registers `ctx.merchantReport`; the Client half mounts the generated `ctx.remote.merchantReport` namespace.

| Field | Default | Meaning |
|---|---|---|
| `apiBaseUrl` | required | Absolute merchant report API base, normally ending in `/api/v1` |
| `requestTimeoutMs` | `30000` | Per-request timeout in milliseconds |
| `artifactOrigins` | report API origin | Additional HTTP(S) origins allowed for artifact downloads; every redirect must remain in this set |
| `maxArtifactBytes` | `52428800` | Maximum artifact response body accepted by the Host |

The API origin must match the enterprise account issuer origin so the Host can resolve and renew its bearer token.

Catalog and generation require `enterpriseAccount`. Adding artifacts to a conversation additionally requires `sessions`, `workingDirectory`, and `fs`; without them, materialization reports unavailable while catalog and generation remain available.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The Host service resolves a token for the configured origin, sends one authenticated request, and retries one HTTP 401 with a renewed token. It rejects response bodies above 2 MiB and validates every accepted payload with Zod. Report samples are returned in ascending `sort_order`; external snake-case fields become Remote-safe JSON data. Artifact materialization reloads the job detail, downloads the authoritative HTTP(S) artifact URL, and writes it under `.dsh/reports` in the Session working directory. Expected API failures remain typed results rather than escaping as transport failures.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Merchant report bundle](../merchant-report-bundle/README.md) mounts this Host service with the report center UI.
- [Enterprise account](../enterprise-account/README.md) owns the access token used by this package.
- [API Gateway](../../../docs/api-gateway.md) owns generated Remote invocation.

<a id="model-experience"></a>
## Model Experience

None, as the package exposes no model tools and does not add model-visible context.

#### KV Cache effect

None. Report data remains in Host and Client UI state and creates no model request prefix.

## Known Limitations and Deferred Work

- Immediate report jobs only; recurring schedules are not part of this package.
- Task status changes only after the user refreshes the run list.
- Artifact materialization writes downloaded bytes into the Session workspace; it does not execute HTML or other artifact content.
- Report API responses larger than 2 MiB are rejected as unsafe protocol input.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
