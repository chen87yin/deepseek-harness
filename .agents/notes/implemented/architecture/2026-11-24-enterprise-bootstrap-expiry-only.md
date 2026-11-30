# Agent Note: Enterprise bootstrap key lifecycle uses expiry only

Status: implemented

English | [中文](2026-11-24-enterprise-bootstrap-expiry-only.zh.md)

## Problem

The bootstrap `modelGateway.renewable` flag duplicated lifecycle information already represented by `expiresAt`, and Desktop inferred a tenant-expiry cause that the response did not establish. A `false` value could stop renewal before the key expired even when the tenant remained valid. Backend `B0475` also gave tenant expiry a gateway-specific response path even though standard authentication and gateway failures are sufficient.

## Decision

The enterprise bootstrap response contains `baseUrl`, `apiKey`, optional `expiresAt`, and `configVersion`; it does not contain `renewable`. Desktop accepts an older response containing the field but strips it rather than validating or acting on it.

Desktop schedules key renewal from `expiresAt`. Renewal pauses only when bootstrap inside the one-hour renewal window returns the same expiry as the previous successful bootstrap. The account notice has one kind and no cause field.

`B0475` has no Desktop mapping and no tenant-expiry sign-out behavior. The backend uses the remaining documented authentication and gateway failures.

## Alternatives considered

- **Keep accepting `renewable` and ignore only `false`.** Keeping a redundant lifecycle input leaves two sources of truth and encourages future consumers to restore the false cause inference.
- **Keep tenant-specific copy without the field.** Desktop still cannot establish that the cause is tenant expiry.
- **Keep `B0475` as a compatibility alias.** The backend is changing the contract directly; a special gateway error path would preserve behavior the product no longer wants.

## Consequences

Key lifecycle behavior now has one persisted input, `expiresAt`. Existing access tokens and gateway keys remain usable until that time, and a stalled expiry still becomes visible and stops the renewal loop.

Older backends remain temporarily compatible at the JSON level because unknown bootstrap fields are stripped. `B0475` no longer signs the account out; a backend that still emits it is outside the current protocol and must be upgraded with the Desktop client.
