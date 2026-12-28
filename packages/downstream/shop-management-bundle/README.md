---
description: "Installable multi-shop configuration profile layer that mounts the Host service and Settings UI."
kind: "package-bundle"
---

# @deepseek-ai/dsh-shop-management-bundle

English | [中文](README.zh.md)

## Summary

The shipped Desktop and Web profiles include this bundle by default. It mounts the multi-shop Host service, Settings UI, and bundled login skill, routes the shop state to a local SQLite database, and supplies the deployment default for the login skill.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

The shipped Desktop and Web profiles include this bundle. Add it to another profile with:

```text
dsh plugin --profile desktop add @deepseek-ai/dsh-shop-management-bundle
```

Set `DSH_SHOP_MANAGEMENT_LOGIN_SKILL` to the independent login skill name. The bundle routes the `shop_management` domain to SQLite under `dshHomePath('storages', 'shop-management.sqlite')` and mounts the bundled `platform-login` skill by default.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The patch registers the SQLite storage backend, routes only the `shop_management` domain to it, and inserts the Host, bundled login skill, and Client rows. It restates the shared `storage-domain` default route so a later deployment patch should own further shared-route overrides. No report bridge package is mounted.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Shop management Host](../shop-management/README.md) owns persistence and Remote methods.
- [Platform login skill](../platform-login/README.md) owns Chrome backend login behavior.
- [Multi-shop Settings UI](../shop-management-ui/README.md) owns the page.

## Model Experience

Indirectly, through the bundled `platform-login` provider, which contributes the login skill to the session catalog.

#### KV Cache effect

None.

## Known Limitations and Deferred Work

- The bundle does not implement platform queries; the bundled login skill only prepares the required Chrome backend tabs.
- Restating the shared storage-domain route is a bundle-owned override; deployments that customize storage routes must place those overrides after this bundle.

### Dev Note

None.
