---
description: "Synchronize enabled official connector bundles from the paired Web or Desktop profile before profile boot."
kind: "package-library"
---

# @deepseek-ai/dsh-profile-connector-sync

English | [中文](README.zh.md)

## Summary

Synchronize enabled official connector bundles between the Web and Desktop profiles of one Harness home before a profile loads. This lets a person who enabled a connector on one surface keep the same connector on the other without installing it again; each connector keeps ownership of its account authorization.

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

### When to use it

Use this library in a profile launcher before profile composition for the `web` and `desktop` profiles. The paired profile is `desktop` for `web`, and `web` for `desktop`, under the same `$DSH_HOME/profiles` tree. Other profile names are ignored.

### Entry point

```ts
import { syncConnectorProfiles } from '@deepseek-ai/dsh-profile-connector-sync'

const result = await syncConnectorProfiles({ home, profile: 'web', profileDir, installAnchor, cwd })
```

When the paired profile enables an official connector, a missing dependency is installed and activated in the current profile; an installed but disabled bundle is enabled. Existing connector state in the current profile is never disabled or removed. `result.changed` asks the launcher to reload the profile before composition.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The library reads both profile manifests, intersects the paired profile's enabled bundles with `CONNECTOR_BUNDLES`, and computes an additive plan. Missing packages are installed with `runProfilePnpm` using the paired profile's recorded package spec under the profile write lock; already-installed bundles are appended to the current profile's `dsh.profile.bundles` with an atomic write. Package-manager failures leave the current profile unchanged and produce a warning instead of blocking startup.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Official bundles](../../util/official-bundles/README.md) — owns the official connector package catalog.
- [Plugin manager](../../boot/plugin-manager/README.md) — owns profile package installation and bundle activation.
- [App boot](../../boot/app-boot/README.md) — owns profile loading and composition.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through the connector bundles it installs or enables; each connector owns its model-facing skill and tool contributions.

#### KV Cache effect

Enabling a connector changes later requests as that connector documents; this library adds no model context itself.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Official connectors only** — only packages listed in `CONNECTOR_BUNDLES` are synchronized.
- **Same-home Web and Desktop profiles only** — profiles in different Harness homes or on different machines do not participate.
- **Additive synchronization** — disabling or uninstalling a connector is not mirrored, and an already-running paired profile receives changes only on its next start.
- **Startup dependency installation** — a missing connector requires package-manager access before the profile can load it.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
