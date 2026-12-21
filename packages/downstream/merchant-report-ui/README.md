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

Mount this Client plugin with `@deepseek-ai/dsh-merchant-report`. It contributes a `报表中心` sidebar entry and its main panel. Select a report to view details, toggle its tenant-shared enabled state, open the single-shop generation form, or insert a generated artifact into the current conversation. The header's create menu opens a new conversation for conversational report creation or opens the report scheduling sheet. The schedule sheet selects one enabled report and one enabled shop, reuses the report parameter controls, creates a daily or weekly task through `ctx.remote.schedule.create`, and opens the existing automation task page after saving when available.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The Client-facing report page subscribes to catalog, shop, and job snapshots owned by its model. A pure schema mapper renders common scalar and date-range fields and falls back to JSON for unsupported nodes. The run table requests ten runs per page, opens detail from the entire row, and formats submission and completion times; elapsed duration is retained in the model but not shown in this version. The schedule sheet builds a `new_once` task instruction containing the exact report, single shop, and validated parameters; each occurrence therefore prepares and submits that report in one dedicated conversation without adding a source column to report run history. Add-to-conversation first asks the Host to materialize the artifact in the current Session's `.dsh/reports` directory, then inserts the returned path as a file reference in that Session's composer. Report and run details share one list/detail layout that becomes a single-column navigation flow on narrow screens.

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
