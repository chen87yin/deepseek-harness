---
description: "Store local multi-shop login configuration, passwords, shared collection scheduling, and one-time login and Chrome state for the Settings page."
kind: "package-reference"
---

# @deepseek-ai/dsh-shop-management

English | [中文](README.zh.md)

## Summary

Use this package to keep local shop profiles, encrypted platform passwords, one shared daily collection schedule, and the trigger prompt consumed by collection tasks. It exposes non-secret shop state through generated Typert Remote methods, while `resolveLoginAccount` remains Host-only for the independent login skill.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Mount the package with the credential service and the Schedule service already available.

| Field | Required | Meaning |
|---|---|---|
| `storeFile` | yes | Absolute path of the versioned local shop document. |
| `loginSkillName` | yes | Configured independent login skill named in collection trigger prompts. |

The Client reads `getState`, `saveShop`, `deleteShop`, `resolveCollectionPrompt`, `saveCollectionSchedule`, `inspectLoginStatuses`, and `getChrome`. Passwords travel only in create or replacement requests and are stored as owner-scoped credential records.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The service owns atomic local persistence, credential coordination, schedule reconciliation, and strict Google Chrome discovery. Collection prompts contain only stable shop IDs, platform and category IDs, and the login skill name. Login inspection is transient and optional; no login state is written back to the durable document.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Multi-shop Settings UI](../shop-management-ui/README.md) owns the page and controls.
- [Multi-shop bundle](../shop-management-bundle/README.md) mounts the Host and Client packages.

## Model Experience

None, as this package registers no model tools. Collection task prompts become model-visible only through the existing Schedule service.

#### KV Cache effect

None.

## Known Limitations and Deferred Work

- Login, verification, browser control, and platform queries remain outside this package.
- Login status is a one-shot page result and is never persisted.
- The package does not store query results or reusable browser session state.

### Dev Note

None.
