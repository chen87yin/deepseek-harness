---
description: "Store DeepSeek Harness credentials in the operating system credential manager instead of a file."
kind: "package-reference"
---

# @deepseek-ai/dsh-credentials-keyring

English | [中文](README.zh.md)

## Summary

Store credential references and plugin records in Windows Credential Manager, macOS Keychain, or Linux Secret Service through `@napi-rs/keyring`. The provider exposes the standard `ctx.credentials` service and uses launch-environment variables only as reference fallbacks.

## Table of Contents

- [Use this package](#use-this-package)
- [Dev Note](#dev-note)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

```yaml
- id: credentials
  name: '@deepseek-ai/dsh-credentials-keyring'
  config:
    service: com.shine-ai.harness.credentials
```

| Field | Default | Meaning |
|---|---|---|
| `service` | `com.shine-ai.harness.credentials` | Service name shown by the platform credential manager |
| `legacyFile` | absent | One-time local YAML document to import and remove after a complete migration |

Each reference and record is stored as one item in the OS credential manager. Empty values are rejected. Records serialize only the credential seam's JSON-safe record; they never enter the YAML credential file. When `legacyFile` names a version-1 credential document, its entries are copied into the keyring and the plaintext file is removed only after every entry succeeds. An omitted or null `refs` or `records` section is an empty section, matching the local credential provider's document format.

## Dev Note

The legacy migration exists only for the transition from `dsh-credentials-local`. It accepts the versioned document with optional `refs` and `records` sections, imports all entries before removing the file, and refuses unknown top-level fields rather than risk deleting unrelated data.

## Model Experience

Indirectly, through the consumers of `ctx.credentials`, which own any model-facing use a stored value enables.

#### KV Cache effect

None.

## Known Limitations and Deferred Work

- **Linux store availability depends on the desktop session** — the provider requires a Secret Service implementation; it does not fall back to the non-persistent keyutils store.
- **Concurrent record updates are serialized only within one provider instance** — Desktop's single-instance guard prevents concurrent Host updates in the supported application.
