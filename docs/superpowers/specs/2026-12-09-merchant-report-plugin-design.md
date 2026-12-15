# Merchant Report Plugin Design

Status: approved for implementation.

## Intent

Add an immediate-run merchant report center to Desktop without modifying upstream Harness packages. Merchants can discover report samples, identify reports their tenant has used, generate a report for selected shops and parameters, and inspect or download generated artifacts.

## Goals

- Deliver the Host HTTP integration and Client UI as independently loadable plugins.
- Keep report selection tenant-shared and editable by ordinary users.
- Make existing report usage visible through an `已使用` badge and a `仅看已使用` filter.
- Support the current nested date-range schema and future scalar or unknown parameters.
- Preserve report form values after submission failures and reuse the same idempotency key.
- Query report jobs only on page entry or explicit refresh.
- Apply DSH slots, primitives, theme tokens, localization, and responsive behavior rather than embedding the standalone HTML prototype.

## Non-goals

- Scheduled reports.
- Automatic task polling.
- In-application HTML execution or preview.
- Persisting report configurations in Harness storage.
- Model tools, Session events, or model-visible report content.

## Packages

- `packages/downstream/merchant-report`: Host service plus generated Client Remote contribution.
- `packages/downstream/merchant-report-ui`: Client presentation and interaction plugin.
- `packages/downstream/merchant-report-bundle`: optional profile layer that mounts the two plugins.

The UI plugin imports Remote declarations type-only. It does not import the Host implementation or receive the enterprise access token.

## Host Contract

`MerchantReportService` is exposed as `ctx.merchantReport` and generates `ctx.remote.merchantReport`.

Methods:

```text
listReports(): Promise<MerchantReportResult<readonly MerchantReport[]>>
setReportSelected(id: string, selected: boolean): Promise<MerchantReportResult<null>>
listShops(): Promise<MerchantReportResult<readonly MerchantShop[]>>
submitJob(request: MerchantReportSubmit): Promise<MerchantReportResult<MerchantReportJobAccepted>>
listJobs(request: MerchantReportJobListRequest): Promise<MerchantReportResult<MerchantReportJobPage>>
getJob(id: string): Promise<MerchantReportResult<MerchantReportJobDetail>>
```

`MerchantReportResult<T>` is either `{ ok: true, value: T }` or `{ ok: false, code, message, status? }`.

The Host resolves the token with `enterpriseAccount.resolveAccessTokenForOrigin(origin)`. It retries one HTTP 401 through `renewAccessTokenForOrigin`. It validates every external response with Zod and maps API failures to typed results.

Configuration:

- `apiBaseUrl`: required absolute HTTP(S) URL, normally `https://<host>/api/v1`.
- `requestTimeoutMs`: default `30000`.

## Client Interaction

The sidebar contributes one `报表中心` panel. The main panel contains two tabs:

- `报表`: search, `仅看已使用`, and a list/detail split.
- `运行记录`: status filters and a list/detail split.

Clicking a report opens its detail. The usage switch calls `setReportSelected`; success refreshes the report catalog. `生成报表` switches the detail panel into the generation form. Submission failure retains all fields. Success selects the new job in `运行记录`.

The generation form maps supported JSON Schema fields: string, integer, number, date, date-range object, boolean, and single-value enums. Unknown or unsupported schema nodes use a JSON parameter editor. Validation is client-side for usability and authoritative on the server.

## Responsive and Accessible Behavior

- Desktop uses a two-column list/detail layout.
- Widths below 768px use one column; opening a row shows the detail view with a back action.
- The report center uses shared primitives, theme tokens, and shared icons.
- Tabs implement keyboard navigation and expose `aria-controls`, `aria-selected`, and tabpanel semantics.
- Filters expose pressed state; switches and search fields have explicit accessible names.
- All interactive states include visible focus styling and keep actions reachable without hover.

## Failure Handling

- Catalog and job-list loading use skeletons.
- Initial load failure shows an in-place retry state.
- Refresh failure keeps the last successful rows.
- Selection mutation is pessimistic and prevents duplicate activation while pending.
- Submission failure retains the request ID and form values.
- Missing downloads are excluded; artifact links are validated as HTTP(S).

## Verification

- Host unit tests cover response validation, auth refresh, timeout, backend errors, page bounds, and idempotent retry behavior.
- Client tests cover list filters, shared selection, dynamic schema rendering, form retention, job filters, detail states, and responsive structure.
- A REAL-composition Loader test mounts the bundle and observes the sidebar/main registrations.
- A keyless browser scenario covers report selection, generation, job refresh, and artifact actions with mocked Host HTTP.
- Run package tests, `pnpm run test:gui`, typecheck/build checks for touched faces, and the repository documentation gates.
