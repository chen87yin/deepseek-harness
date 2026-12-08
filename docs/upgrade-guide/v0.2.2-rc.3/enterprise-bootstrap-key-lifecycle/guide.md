---
kind: upgrade-guide
description: "Enterprise bootstrap responses omit renewable and no longer use B0475 for tenant expiry."
---
# Enterprise bootstrap key lifecycle

English | [中文](guide.zh.md)

## Change

The enterprise `/api/v1/desktop/bootstrap` response no longer defines `modelGateway.renewable`. Desktop ignores the field if an older backend still sends it. Key renewal is now controlled only by `expiresAt`: the one-hour renewal window, scheduling, and the unchanged-expiry pause remain.

The non-secret account notice has no `reason` field because unchanged expiry is its only condition. Desktop no longer gives `B0475` special handling and no longer maps it to `TENANT_EXPIRED` or enterprise sign-out. Backend integrations must stop returning `B0475`.

## Migration

1. Remove `modelGateway.renewable` from the Java bootstrap response and its response schema.
2. Remove response paths that emit `B0475`; use the remaining documented authentication and gateway failures.
3. Restart the Java service and call bootstrap with a `model_gateway`-scoped access token. Confirm `data.modelGateway` has `baseUrl`, `apiKey`, `expiresAt`, and `configVersion`, with no `renewable`.
4. Restart Desktop and confirm the account area no longer shows the tenant-expiry renewal notice solely because of a bootstrap field.
