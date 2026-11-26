---
description: "Shihe Jingzhi Harness product branding for the sidebar and blank home."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-brand-official

English | [中文](README.zh.md)

## Summary

This package supplies the Shihe Jingzhi Harness product mark and compact Chinese name in the Web and Desktop sidebar, plus the mark before the blank-home headline. The artwork uses separate light and dark assets and does not depend on a client build profile.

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

The shipped Web and Desktop compositions mount this plugin by default. It occupies the sidebar mark, sidebar name, and blank-home brand slots. The full product name remains owned by the Desktop shell, locale, packaging, and window-title configuration.

### Asset selection

The mark uses `shihe-mark-light.svg` for light surfaces and `shihe-mark-dark.svg` for dark surfaces. Both assets are package-local and load through the Client asset route. The sidebar uses the compact name “十禾经智” from the package's `brand` locale namespace; the complete “十禾经智 harness” name appears on the welcome page and in native application metadata.

### Replacing the brand

A deployment with another identity leaves this package out and composes a package that occupies the same slots. The artwork identity is not runtime-configurable.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The sidebar mark and name install as one declaration-aware registration set. Nested `ctx.slots.inject()` calls wait for the sidebar declarations, withdraw both occupants together, and recover after HMR. The hero mark has its own declaration-aware registration. All registrations activate in every Client build profile so local development and packaged products share the same identity.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [ui-sidebar](../ui-sidebar/README.md) — declares the sidebar mark and name slots.
- [ui-conversation](../ui-conversation/README.md) — declares the blank-home brand-mark slot.
- [Web client architecture](../../../docs/subsystems/web-client.md) — browser plugin loading and slot registration.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package contributes browser presentation only; nothing here reaches a model request.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Supplied SVG assets contain embedded raster artwork** — they are suitable for the current UI sizes, but a pure-vector master is still required for unrestricted print and high-scale use.
- **The browser title is independent** — `DSH_CLIENT_TITLE` selects title text at build time rather than through a UI slot.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
