---
description: "Add the merchant report Host service and report center Client page to an installable dsh profile."
kind: "package-bundle"
---

# @deepseek-ai/dsh-merchant-report-bundle

English | [中文](README.zh.md)

## Summary

The shipped Desktop and Web profiles include this bundle by default, so both gain merchant report generation and run history without installing another plugin. Other profiles can add or remove the bundle as a layer. It mounts the Host API integration, the Client report center, and the generated Remote package registration. On Windows, it also starts the local ecom agent bridge for same-machine Chrome login and report work. Removing the bundle removes the sidebar entry and services on the next profile start.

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

The shipped Desktop and Web profiles include this bundle by default. Use these commands to add it to another profile whose enterprise account and Typert loader are already available, or to reinstall it after removal:

```text
dsh plugin --profile desktop add @deepseek-ai/dsh-merchant-report-bundle
dsh plugin --profile desktop remove @deepseek-ai/dsh-merchant-report-bundle
```

Set `DSH_MERCHANT_REPORT_API_BASE` to the report API base, normally `https://host/api/v1`. Missing values fail the Host row at load. When artifacts use another origin, set `DSH_MERCHANT_REPORT_ARTIFACT_ORIGINS` to a comma-separated list of those HTTP(S) origins so the Host can download them for conversation references without accepting arbitrary URLs.

On Windows, the bundle also mounts `@deepseek-ai/dsh-ecom-agent-bridge`. The bridge defaults to Chrome under `ProgramFiles` and keeps template, marker, task, and workspace data under `%LOCALAPPDATA%` (`ecom-chrom-bridge` and `DeepSeek Harness\ecom-agent-bridge\tasks`). Set a `DSH_ECOM_AGENT_BRIDGE_*` environment variable in the owning process or override the `ecom-agent-bridge` row to change those paths; see the [bridge reference](../ecom-agent-bridge/README.md) for the complete mapping. Non-Windows hosts disable the bridge row.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The patch updates the existing `typert-loader` package list and inserts `merchant-report`, `merchant-report-ui`, and the Windows-gated `ecom-agent-bridge` rows. The Host package owns HTTP authentication and validation; the Client package owns all visible report UI; the bridge package owns the local Named Pipe, Chrome lifecycle, and temporary Agent execution.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Merchant report Host](../merchant-report/README.md) owns the authenticated API.
- [Report center UI](../merchant-report-ui/README.md) owns the Client page.
- [Web application bundle](../../bundle/web-app/README.md) supplies the shell slots used by the UI.

<a id="model-experience"></a>
## Model Experience

None, as the inserted Host and Client packages add no model-visible behavior.

#### KV Cache effect

None.

## Known Limitations and Deferred Work

- The bundle expects enterprise account authentication and does not create an account session.
- Scheduled report execution is outside this bundle.
- The API base remains deployment configuration rather than a bundle constant.
- A profile patch replaces the whole `typert-loader.packages` array. Upstream compositions that add another Typert contributor must add it beside `file-reference`, `enterprise-account`, and `merchant-report` in this bundle patch.
- The ecom agent bridge runs only on Windows and is disabled on other hosts.
- The ecom agent bridge publishes one discovery file for the current user, so run only one bridge-serving DSH process at a time.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
