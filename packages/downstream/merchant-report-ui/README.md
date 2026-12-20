---
description: "Browse merchant report samples, enable reports, generate with one shop, inspect run artifacts, and add artifacts to conversations."
kind: "package-reference"
---

# @deepseek-ai/dsh-merchant-report-ui

English | [中文](README.zh.md)

## Summary

Use this Client plugin to discover merchant report samples, enable the reports the tenant uses, generate one shop's report immediately, review run results, and add an artifact to the current conversation as a file reference. The page keeps the report catalog and run history in one place. It relies on the merchant report Host for authentication and API access.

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

Mount this Client plugin with `@deepseek-ai/dsh-merchant-report`. It contributes a `报表中心` sidebar entry and its main panel. Select a report to view details, toggle its tenant-shared enabled state, open the single-shop generation form, or insert a generated artifact into the current conversation.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The Client-facing report page subscribes to catalog, shop, and job snapshots owned by its model. A pure schema mapper renders common scalar and date-range fields and falls back to JSON for unsupported nodes. Add-to-conversation first asks the Host to materialize the artifact in the current Session's `.dsh/reports` directory, then inserts the returned path as a file reference in that Session's composer. Report and run details share one list/detail layout that becomes a single-column navigation flow on narrow screens.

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

- Scheduled report management is not included.
- HTML artifacts can be downloaded, opened externally, or added as file references; the app does not execute report HTML.
- Runs refresh only after page entry or explicit refresh.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
