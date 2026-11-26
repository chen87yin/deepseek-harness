---
description: "Show the authenticated enterprise account and provide explicit sign-out in the Desktop sidebar."
kind: "package-reference"
---

# @deepseek-ai/dsh-enterprise-account-ui

English | [中文](README.zh.md)

## Summary

Show the current enterprise user and tenant in the Desktop sidebar with Settings and current-account sign-out actions. The expanded launcher shows the account name and tenant; the collapsed launcher keeps the avatar and opens the same account menu. The launcher refreshes account data and non-secret account notices from the enterprise account Remote service every 30 seconds and reports initial-load, model-gateway renewal pause, and sign-out failures in place.

## Table of Contents

- [Use this package](#use-this-package)
- [Dev Note](#dev-note)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Mount the package with `@deepseek-ai/dsh-enterprise-account` in the Desktop profile. The browser entry mounts the account package's generated Remote contribution, then registers the `settings.launcher` account entry and reads `enterpriseAccount/getProfile`. The account menu preserves Settings and supports only signing out the current account; switching accounts requires signing out and signing in again.

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>

## Model Experience

None, as the account launcher only presents identity and sign-out controls.

#### KV Cache effect

None; the launcher does not modify model requests.

## Known Limitations and Deferred Work

- **Profile refresh is polling-based** — principal data refreshes every 30 seconds; token and session lifecycle remain owned by `@deepseek-ai/dsh-enterprise-account`.
