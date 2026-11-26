---
description: "Install the downstream enterprise OIDC account provider and disable the built-in DeepSeek API-key and account surfaces."
kind: "package-bundle"
---

# @deepseek-ai/dsh-enterprise-auth-bundle

English | [中文](README.zh.md)

## Summary

Install enterprise OIDC Desktop authentication as one profile layer. The bundle disables the built-in DeepSeek API-key and account-model routes, replaces the file credential store with the OS credential manager, enables explicit Typert discovery, mounts the enterprise account provider, and connects its authenticated session to the account-scoped model gateway.

## Table of Contents

- [Install](#install)
- [Configuration](#configuration)
- [Dev Note](#dev-note)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="install"></a>
## Install

The Desktop distribution's managed profile includes this bundle by default and upgrades an existing Web profile by appending it. The normal Desktop launch therefore enables enterprise authentication without a manual plugin command.

For a custom profile, install it explicitly:

```sh
dsh plugin --profile desktop add @deepseek-ai/dsh-enterprise-auth-bundle
```

Development starts Desktop with `DSH_ENTERPRISE_AUTH=1`. Packaged builds enable it automatically when `DSH_ENTERPRISE_ISSUER` is embedded during packaging. Production builds must use an HTTPS issuer. Test deployments may explicitly set `DSH_ENTERPRISE_AUTH_HTTP_ORIGIN` to the same HTTP origin.

<a id="configuration"></a>
## Configuration

| Environment variable | Meaning |
|---|---|
| `DSH_ENTERPRISE_ISSUER` | Exact OIDC issuer URL, optionally path-prefixed |
| `DSH_ENTERPRISE_CLIENT_ID` | Public Desktop client ID; defaults to `dsh-desktop` |
| `DSH_ENTERPRISE_AUTH` | Must be `1` to enforce Desktop admission |
| `DSH_ENTERPRISE_AUTH_HTTP_ORIGIN` | Optional test-only HTTP origin exception |

Set `DSH_ENTERPRISE_ISSUER` while packaging to embed the issuer in the installed application. A packaged application without either an embedded issuer or the launch environment fails closed instead of starting with an unconfigured enterprise issuer. A non-root issuer path changes discovery and token URLs, while enterprise model-gateway requests remain rooted at the issuer origin.

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The model-gateway row uses `DSH_ENTERPRISE_ISSUER` as its API origin and remains separate from OIDC token handling. The media-tool row adds `generate_image` and `generate_video`; `generate_image` also edits selected conversation images, and the tools store generated media as account-scoped attachments.

</details>

## Model Experience

None, as the bundle changes Desktop authentication composition without adding model-visible input.

#### KV Cache effect

None; the bundle does not change model request prefixes.

## Known Limitations and Deferred Work

- **Account switching requires a Host restart** — login changes the account storage scope and restarts the Host; in-application account switching remains unsupported.
