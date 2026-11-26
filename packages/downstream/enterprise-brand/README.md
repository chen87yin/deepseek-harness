---
description: "Apply the Shihe Jingzhi product mark and name in the Web and Desktop client."
kind: "package-reference"
---

# @deepseek-ai/dsh-enterprise-brand

English | [中文](README.zh.md)

## Summary

Show the Shihe Jingzhi product mark in the sidebar and blank-home headline. The package supplies separate light and dark artwork and the compact Chinese product name. The enterprise bundle disables the upstream brand package and mounts this downstream occupant set in its place.

## Table of Contents

- [Use this package](#use-this-package)
- [Dev Note](#dev-note)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Mount the package in a Web or Desktop profile that also declares `sidebar.brand.mark`, `sidebar.brand.name`, and `conversation.hero.brand.mark`. The enterprise bundle performs that composition. The plugin registers all three declarations, withdraws them together, and recovers after HMR.

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>

<a id="model-experience"></a>
## Model Experience

None, as the package only occupies visual brand slots.

#### KV Cache effect

None; the brand does not modify model requests.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **The complete product name remains shell-owned** — Desktop metadata and the welcome page set the full name outside this package.
