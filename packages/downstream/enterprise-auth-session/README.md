---
description: "Validate persisted enterprise OIDC sessions and derive the shared Web and Desktop account scope."
kind: "package-library"
---

# @deepseek-ai/dsh-enterprise-auth-session

English | [中文](README.zh.md)

## Summary

Validate a stored enterprise OIDC session and derive its account scope consistently for DSH Web and Desktop. The enterprise account service and pre-boot Web profile launcher consume this library so they reject malformed records and foreign issuer or client IDs through one implementation.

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

Use this library when code already has a serialized enterprise credential record and must validate it or determine its account scope before a Cordis profile is active. `@deepseek-ai/dsh-enterprise-account` uses it for Host session reads, and `@deepseek-ai/dsh-enterprise-auth-bundle` uses it before Web Session and storage configuration.

### Entry point

```ts
import { enterpriseAccountScopeFromRecord } from '@deepseek-ai/dsh-enterprise-auth-session'

const record: unknown = {}
const scope = enterpriseAccountScopeFromRecord(record, 'https://auth.example.com', 'dsh-desktop')
```

A matching grant returns the SHA-256 account scope. A missing record or another issuer or client ID returns `null`; a non-grant or malformed session throws.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The library parses the owner-defined grant payload, normalizes the configured issuer, and hashes the stored normalized issuer plus the authenticated user ID. Callers own Keyring access and token refresh.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Enterprise account](../enterprise-account/README.md) - OIDC sign-in, refresh, and safe account state.
- [Enterprise authentication bundle](../enterprise-auth-bundle/README.md) - Web and Desktop profile composition.
- [Enterprise authentication reference](../../../docs/enterprise-desktop-authentication.md) - cross-package flow and storage isolation.

-----

<a id="model-experience"></a>
## Model Experience

None, as stored-session validation affects account storage selection without adding model-visible input.

#### KV Cache effect

None; stored-session validation does not modify model request prefixes.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- This library validates stored data but does not access the OS keyring or refresh tokens.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
