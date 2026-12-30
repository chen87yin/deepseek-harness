---
description: "Browse merchant report samples, enable reports, generate or schedule with one shop, inspect run artifacts, and add artifacts to conversations."
kind: "package-reference"
---

# @deepseek-ai/dsh-merchant-report-ui

English | [中文](README.zh.md)

## Summary

Use this Client plugin to discover merchant report samples, enable the reports the tenant uses, generate one shop's report immediately, schedule a recurring report, review run results, and add an artifact to the current conversation as a file reference. The page keeps the report catalog and run history in one place. It relies on the merchant report Host for authentication and API access and on the Schedule Remote for recurring tasks.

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

Mount this Client plugin with `@deepseek-ai/dsh-merchant-report`. It contributes the `Report center` sidebar entry and main panel with linked Reports and Run history views. The split **Create report** control opens either a new conversation draft or the scheduling workspace. The Reports view filters by name, description, and enabled state, keeps a fixed-width detail sheet beside the catalog, and disables creation for reports that are not enabled. Each enabled report row and the header menu open conversational creation with a readable parameter summary instead of raw JSON. Choosing **Schedule generation** opens an enabled-report picker beside a dedicated schedule sheet for one shop, schema parameters, daily or weekly timing, the local time zone, and a live summary; saving creates a `new_once` task through `ctx.remote.schedule.create` and opens the automation task page when available. The generation workspace lets the user switch enabled reports while keeping generation-specific input; its live summary shows placeholders until values are supplied, and a successful submission returns to Run history with the new task selected. Run history filters by status and shows submission time, elapsed duration, and status in one selected detail sheet; it refreshes only on entry or explicit refresh. Successful runs expose each artifact for download or chat handoff, including **Add all to chat** with progress and per-artifact added state.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The Client-facing report page subscribes to catalog, shop, and job snapshots owned by its model. The catalog and run-history views share a two-column workspace that collapses to a single-column navigation flow on narrow screens; desktop layout selects the first report or run when the pane can show both sides, while an explicit close keeps the list-only view. A pure schema mapper renders scalar, enum, boolean, date, and date-range fields, falls back to JSON for unsupported nodes, and feeds both requirement lists and readable summaries; date ranges reject incomplete or reversed endpoints. The run table requests ten runs per page and formats submission time, elapsed duration, and status. Conversational creation writes the readable report summary into the new conversation prompt without exposing raw JSON Schema. The schedule sheet preserves timing choices when reports change, validates time and weekday controls in place, and builds a `new_once` task instruction containing the exact report, single shop, and validated parameters without adding a source column to run history. Add-to-conversation asks the Host to materialize the artifact in the current Session's `.dsh/reports` directory, then inserts the returned path as a file reference in that Session's composer without leaving the run detail. Batch handoff processes only unadded artifacts in order, retains successful references after a partial failure, and leaves failed items retryable.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Merchant report Host](../merchant-report/README.md) owns API access and response validation.
- [Merchant report bundle](../merchant-report-bundle/README.md) installs both plugins as one profile layer.
- [UI primitives](../../client/ui-primitives/README.md) owns the shared controls and icons.

<a id="model-experience"></a>
## Model Experience

None, as the plugin adds no model tools or model-visible context.

#### KV Cache effect

None. Report catalog and run data do not enter model requests.

## Known Limitations and Deferred Work

- Scheduled reports can be created here, but editing, pausing, running now, and deleting remain on the existing automation task page.
- Only daily and weekly report schedules use guided controls here; advanced schedule rules remain available on the existing automation task page.
- HTML artifacts can be downloaded, opened externally, or added as file references; the app does not execute report HTML.
- Runs refresh only after page entry or explicit refresh.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
