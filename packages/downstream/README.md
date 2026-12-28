---
description: "Downstream-only authentication and product integrations maintained outside the upstream component groups."
kind: "package-group"
---

# Downstream integrations

English | [中文](README.zh.md)

## Summary

This group contains integrations owned by downstream deployments. The Desktop profile mounts the enterprise bundle by default; other profiles mount or disable these packages explicitly. Packages here do not change upstream capability implementations.

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

| Package | Role |
|---|---|
| [`credentials-keyring/`](credentials-keyring/README.md) | OS credential-manager provider used by the Desktop deployment |
| [`enterprise-account/`](enterprise-account/README.md) | Enterprise OIDC account login and tenant-scoped identity |
| [`enterprise-account-ui/`](enterprise-account-ui/README.md) | Sidebar enterprise identity and sign-out UI |
| [`enterprise-brand/`](enterprise-brand/README.md) | Enterprise sidebar and blank-home product identity |
| [`enterprise-media/`](enterprise-media/README.md) | Authenticated streaming of generated video attachments |
| [`enterprise-media-ui/`](enterprise-media-ui/README.md) | Generated image and video Conversation presentation |
| [`enterprise-model-gateway/`](enterprise-model-gateway/README.md) | Account-scoped model-gateway bootstrap and pi-ai route |
| [`enterprise-model-startup/`](enterprise-model-startup/README.md) | Bounded enterprise-provider synchronization during profile startup |
| [`tool-enterprise-media/`](tool-enterprise-media/README.md) | Model-facing enterprise image and video generation with durable attachments |
| [`ecom-agent-bridge/`](ecom-agent-bridge/README.md) | Local Windows Named Pipe bridge for Chrome login and report-generation Agents |
| [`enterprise-auth-session/`](enterprise-auth-session/README.md) | Shared stored-session validation and account-scope derivation |
| [`enterprise-auth-bundle/`](enterprise-auth-bundle/README.md) | Installable Web and Desktop authentication profile layer |
| [`profile-connector-sync/`](profile-connector-sync/README.md) | Shared Web and Desktop synchronization for enabled official connectors |
| [`merchant-report/`](merchant-report/README.md) | Merchant report HTTP integration and generated Client Remote contribution |
| [`merchant-report-ui/`](merchant-report-ui/README.md) | Merchant report catalog, generation form, and run-history UI |
| [`merchant-report-bundle/`](merchant-report-bundle/README.md) | Installable profile layer for the merchant report Host and Client plugins |
| [`platform-login/`](platform-login/README.md) | Bundled Skill for opening and authenticating Chrome platform data backends |
| [`shop-management/`](shop-management/README.md) | Local multi-shop configuration, passwords, shared scheduling, and trigger prompts |
| [`shop-management-ui/`](shop-management-ui/README.md) | Settings page for multi-shop accounts, collection categories, schedule, and Chrome detection |
| [`shop-management-bundle/`](shop-management-bundle/README.md) | Installable profile layer for the shop-management Host and Client plugins |

-----

<a id="related-documentation"></a>
## Related documentation

- [Downstream package rules](AGENTS.md) - placement, extension-point use, and local verification.
- [Enterprise desktop subsystem](../../docs/subsystems/enterprise-desktop.md) - public account types, service and event ownership, and runtime boundaries.
- [Enterprise desktop authentication and model gateway](../../docs/enterprise-desktop-authentication.md) - end-to-end OIDC, model gateway, storage, and Desktop integration contract.

-----

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
