# Agent Note: merchant reports as downstream Host and Client plugins

Status: implemented

English | [中文](2026-12-09-merchant-report-downstream-plugins.zh.md)

## Problem

Merchants need to discover the report samples their tenant has selected, generate a report for one or more shops, and retrieve the generated HTML, Markdown, and JSON artifacts. The report API requires an enterprise OIDC access token and accepts a report schema that can grow without a client release. The feature must remain removable from official Harness compositions and must not put tenant credentials or an executing HTML surface into the browser.

## Decision

### Separate Host, Client, and bundle packages

[`@deepseek-ai/dsh-merchant-report`](../../../../packages/downstream/merchant-report/README.md) owns the enterprise-authenticated HTTP integration and contributes the generated `ctx.remote.merchantReport` Client Remote declaration. [`@deepseek-ai/dsh-merchant-report-ui`](../../../../packages/downstream/merchant-report-ui/README.md) contributes the sidebar entry and main page through slots. [`@deepseek-ai/dsh-merchant-report-bundle`](../../../../packages/downstream/merchant-report-bundle/README.md) mounts both rows and adds the Host package to `typert-loader.packages`. The UI imports the Remote declaration type-only and cannot reach the enterprise token.

All three runtime packages live under `packages/downstream`; the upstream `apps/web` tree owns only the browser acceptance fixture and test through the audited `14-merchant-report-acceptance` patch.

The Host resolves the token for the API origin, sends the request, and retries one HTTP 401 after renewing the token. Every successful payload is decoded through a bounded JSON reader and validated with Zod; a response above 2 MiB is rejected as a protocol failure instead of being accepted as an empty result. Backend codes and messages remain typed results, so the Client does not branch on localized message text.

### The server owns shared selection and validation

Report selection is tenant-shared and ordinary users can change it with the idempotent selection endpoint. After a successful mutation, the Client reloads the report catalog instead of patching only its local copy. Report forms map the supported scalar, date, date-range, boolean, enum, and unknown JSON nodes; the server remains the authority for schema validation. A failed submission keeps the form values and the same `requestId`, while changing a field or shop starts a new request identity.

### Queries follow page entry and explicit refresh

The report page does not poll. Mounting the Client plugin registers the page without querying the API. Entering the selected main page loads the catalog, shops, and first run page; navigating away and back loads them again. The refresh action queries the active view. This keeps a profile with the plugin installed from contacting the report API before a user opens the page.

### Artifacts leave the application boundary

Successful run details show the three returned artifact links. The Client permits only absolute HTTP(S) URLs and opens them externally; it never renders report HTML inside the application. The Host does not proxy artifact bytes.

### The bundle restates every Typert contributor it needs

Profile patches replace a row's complete `config`. The merchant bundle therefore restates the current `typert-loader` list: `@deepseek-ai/dsh-file-reference`, `@deepseek-ai/dsh-enterprise-account`, and `@deepseek-ai/dsh-merchant-report`. Those packages are bundle dependencies. When an upstream composition adds another Typert contributor, the bundle must add it to the same list rather than assuming that arrays merge across patch layers.

## Alternatives considered

**Add the feature directly to upstream Client and Web bundles.** This would make a deployment-specific enterprise API part of every official composition and remove the option to uninstall it independently.

**Let the browser call the merchant API and hold the access token.** The token would cross the Host-only credential boundary, and browser code would become responsible for token renewal and external-response validation.

**Render the existing standalone HTML prototype in an iframe.** It would duplicate DSH layout, locale, theme, and accessibility behavior and would execute report HTML inside the application.

**Generate only one JSON editor for every report schema.** The current and expected schemas have fields for which native date, number, boolean, and select controls are clearer and safer. Unsupported nodes retain the JSON fallback.

**Poll every queued report until it finishes.** The API contract requires page-entry or manual refresh only; polling would add background traffic and require another lifecycle and cancellation policy.

## Consequences

- The Host and UI can be updated or removed independently through the bundle, and report credentials and external response validation remain on the Host.
- The 2 MiB response ceiling is a protocol safety limit. A deployment that legitimately needs larger report metadata must revise this decision and the corresponding tests.
- Schema support is intentionally finite. A new top-level scalar maps when it fits the supported kinds; other nodes stay usable through JSON.
- The Typert list is a maintenance point across upstream releases because profile patches do not merge arrays.
- Runs do not update in the background. Users see a new status after entering the page or refreshing the run view.
- Report HTML, Markdown, and JSON artifacts are downloaded or opened outside the application and are not part of Session content.

## Testing

Unit tests cover schema mapping, unknown JSON parameters, form retention and request IDs, status filtering, localized labels, failed detail loads, selection refresh, one-shot 401 renewal, oversized responses, sorting, and profile composition. A real Host/Client/account composition browser scenario covers report selection, generation, run detail, download actions, light and dark themes, and a 390px viewport without page-wide horizontal scrolling.
