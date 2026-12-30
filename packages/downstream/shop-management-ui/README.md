---
description: "Settings page for managing local multi-shop accounts, collection categories, shared scheduling, login status, and Google Chrome detection."
kind: "package-reference"
---

# @deepseek-ai/dsh-shop-management-ui

English | [中文](README.zh.md)

## Summary

Use this package to add the `Multi-shop configuration` Settings section. It edits non-secret shop profiles and passwords, adjusts the shared collection schedule, starts immediate collection through a Host-built prompt, shows a transient login status, and detects Google Chrome.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Mount the package beside the shop-management Host service, locale, settings shell, workspace, and UI primitives. It registers one `settings.section` with ID `multi-shop`.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The page model loads state, login status, and Chrome once on entry and keeps statuses only in page memory. Password input is component-local and excluded from the model snapshot. Saving a new account reloads the page state and returns to the shop list. All product copy is locale-owned.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Shop management Host](../shop-management/README.md) owns persistence and Remote methods.
- [Settings shell](../../client/ui-settings/README.md) owns the section contract.

## Model Experience

None, as the settings page adds no model input.

#### KV Cache effect

None.

## Known Limitations and Deferred Work

- Actual assembled-page browser verification requires a mounted profile bundle.
- Login and platform query behavior remain outside this package.

### Dev Note

None.
