---
description: "Call the merchant report API with the current enterprise tenant and expose typed report, shop, job, and artifact results to the Client."
kind: "package-reference"
---

# @deepseek-ai/dsh-merchant-report

English | [中文](README.zh.md)

## Summary

Use this package to load merchant reports, manage tenant selection, run or schedule reports, inspect artifacts, and materialize artifacts for conversation references. The Host registers `report_catalog`, `report_jobs`, `report_job`, `report_schedule`, `report_prepare`, and `report_generate` so a conversation can select one enabled report and shop, validate parameters, query run status and artifacts, create recurring tasks, confirm immediate requests, and submit idempotently. Enterprise tokens stay in the Host; results are typed and validated. Recurring storage belongs to the Schedule service, and RPA execution remains outside this package.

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
| `preparedRequestTtlMs` | `600000` | Lifetime of a model-prepared report request before it must be prepared again |
| `maxPreparedRequests` | `200` | Maximum unexpired model-prepared requests retained by the Host |

The API origin must match the enterprise account issuer origin so the Host can resolve and renew its bearer token.

Catalog and generation require `enterpriseAccount` and `tools`. Interactive model submission additionally uses the optional `approval` service; without it, `report_generate` reports that confirmation is unavailable. Conversation scheduling additionally uses the optional `schedule` service; without it, `report_schedule` reports that scheduling is unavailable. Calls triggered by a scheduled message reuse the scheduled task's user authorization and need no second prompt. Adding artifacts to a conversation additionally requires `sessions`, `workingDirectory`, and `fs`; without them, materialization reports unavailable while catalog and generation remain available. File writes use the Session's current `sandboxPolicy`, so `read-only` Sessions refuse materialization and `workspace-write` Sessions can write under their working directory.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The Host service resolves a token for the configured origin, sends one authenticated request, and retries one HTTP 401 with a renewed token. It rejects response bodies above 2 MiB and validates every accepted payload with Zod. Report samples are returned in ascending `sort_order`; external snake-case fields become Remote-safe JSON data. Artifact materialization reloads the job detail, downloads the authoritative HTTP(S) artifact URL, and writes it under `.dsh/reports` in the Session working directory. Expected API failures remain typed results rather than escaping as transport failures.

The model tools expose only reports whose backend `selected` flag enables them for the tenant and shops whose status is `ENABLED`. `report_jobs` maps a bounded page of `listJobs` results to current run summaries, and `report_job` maps one `getJob` detail with frozen parameters, shop identities, failure details, and artifact metadata; both are read-only and concurrency-safe. `report_schedule` validates the same exact report, single shop, parameter object, local time, recurrence, and IANA time zone, then creates a `new_once` task through the Schedule service with an instruction that prepares and submits that report at every occurrence. `report_prepare` validates the supplied parameter object against the report's JSON Schema with Ajv and stores the exact single-shop request under a session-bound `requestId`. `report_generate` re-reads the catalog before submission, asks the interactive approval service for that exact request, and reuses the same idempotency key for retries. A successful result is retained for the same `requestId`, so a repeated call returns the original acceptance receipt instead of creating another job or refreshing its status. The approval prompt shown to the user summarizes parameters with their schema titles and readable values such as date ranges, while the approval reason keeps the exact serialized parameters for auditing.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Merchant report bundle](../merchant-report-bundle/README.md) mounts this Host service with the report center UI.
- [Enterprise account](../enterprise-account/README.md) owns the access token used by this package.
- [API Gateway](../../../docs/api-gateway.md) owns generated Remote invocation.

<a id="model-experience"></a>
## Model Experience

### `report_catalog`, `report_jobs`, `report_job`, `report_schedule`, `report_prepare`, and `report_generate`

#### What the model sees

The generated schemas for the six tools. `report_catalog` returns enabled reports with their JSON parameter schemas and enabled shops. `report_jobs` returns one page of run summaries with optional status filtering, including current status, timestamps, and failure fields. `report_job` returns one run's current status, frozen parameters, shop IDs, failure details, and artifact metadata. `report_schedule` returns the created schedule ID, title, next occurrence, and daily or weekly recurrence. `report_prepare` returns a short-lived `requestId` plus the exact report, shop, and parameters. `report_generate` returns the accepted `taskId`, `QUEUED` status, and creation time. The model instructions require an exact report and single shop, user authorization before creating a schedule, user confirmation for interactive submission, a fresh preparation for every new run, and on-demand status queries through `report_jobs` or `report_job` without automatic polling.

#### Token effect

The six tool schemas consume prompt tokens in every Agent scope where the merchant report service is mounted. Each invoked tool appends its arguments and canonical JSON result to model history.

#### KV Cache effect

Append-only after a tool call. New arguments and results do not invalidate an earlier reusable request prefix; mounting or disposing the merchant report service changes the tool schema set.

## Known Limitations and Deferred Work

- Immediate report jobs only; recurring schedules are owned by the Schedule service and are not stored by this package.
- Interactive model submission requires the approval service. A prepared request is held in memory, so a Host restart requires preparing it again.
- Task status changes only after the user refreshes the run list.
- Artifact materialization writes downloaded bytes into the Session workspace; it does not execute HTML or other artifact content.
- Report API responses larger than 2 MiB are rejected as unsafe protocol input.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
