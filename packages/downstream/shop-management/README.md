---
description: "Store local multi-shop login configuration, platform passwords, shared collection scheduling, and one-time login and Chrome state in one SQLite-backed domain record."
kind: "package-reference"
---

# @deepseek-ai/dsh-shop-management

English | [中文](README.zh.md)

## Summary

Use this package to keep local shop profiles, platform passwords, one shared daily collection schedule, and the trigger prompt consumed by collection tasks. The complete state is one schema-validated `shop_management` storage-domain record routed to SQLite; `getState` exposes non-secret state through generated Typert Remote methods, while `resolveLoginAccount` remains Host-only for the independent login skill.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Mount the package with `ctx.storageDomain` and the Schedule service already available.

| Field | Required | Meaning |
|---|---|---|
| `loginSkillName` | yes | Configured independent login skill named in collection trigger prompts. |

The Client reads `getState`, `saveShop`, `deleteShop`, `resolveCollectionPrompt`, `saveCollectionSchedule`, `inspectLoginStatuses`, and `getChrome`. Passwords travel only in create or replacement requests and are stored inside the same SQLite-backed state record.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The service owns one SQLite-backed storage-domain record, schedule reconciliation, and strict Google Chrome discovery. Collection prompts contain only stable shop IDs, platform and category IDs, and the login skill name. Login inspection is transient and optional; no login state is written back to the durable record.

Chrome discovery never executes `chrome.exe` on Windows or the Chrome executable on macOS: it reads Windows file-version metadata through a hidden non-interactive PowerShell query and macOS `Info.plist` directly. Linux uses `google-chrome --version` only when a candidate file exists.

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
- Platform passwords are stored in the SQLite database file. The backend creates missing directories and files owner-only, so confidentiality depends on operating-system file permissions rather than application-level encryption.

### Dev Note

None.
