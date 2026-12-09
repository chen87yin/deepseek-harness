# Merchant Report Plugin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an installable merchant report center for immediate report generation and result retrieval.

**Architecture:** A downstream Host/Remote plugin owns enterprise-authenticated HTTP and response validation. A Client plugin contributes the report center to the sidebar and main slots. An installable bundle composes both plugins without modifying upstream packages.

**Tech Stack:** TypeScript, Cordis, Typert Remote, Zod, React, CSS Modules, Vitest, Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-merchant-report-plugin-design.md`

## Global Constraints

- IDs stay strings.
- Access tokens stay in the Host.
- Do not add scheduled reports or automatic polling.
- Use shared UI primitives, semantic `--dsw-*` tokens, and locale dictionaries.
- No runtime imports of another feature plugin.
- Do not modify upstream packages to make this feature work.
- Unknown parameter schemas must remain usable through a JSON fallback.

## Review Focus

- A tenant member changes `selected` while another member views the catalog; a successful mutation must refresh from the server rather than patch only local state.
- A malformed or oversized external response must not be treated as empty valid data.
- A 401 during any operation must refresh once and never loop.
- A failed submission must reuse its request ID so retry cannot create a second job.
- A 390px viewport must expose the primary action without page-wide horizontal scrolling.

---

### Task 1: Host Package and Wire Types

**Files:**
- Create: `packages/downstream/merchant-report/package.json`
- Create: `packages/downstream/merchant-report/tsconfig.json`
- Create: `packages/downstream/merchant-report/tsconfig.host.json`
- Create: `packages/downstream/merchant-report/tsconfig.client.json`
- Create: `packages/downstream/merchant-report/tsdown.config.ts`
- Create: `packages/downstream/merchant-report/src/types.ts`
- Create: `packages/downstream/merchant-report/src/protocol.ts`
- Create: `packages/downstream/merchant-report/tests/protocol.spec.ts`
- Modify: `tsconfig.json`
- Modify: `packages/downstream/README.md`

**Interfaces:**
- Consumes: the Merchant Report API document.
- Produces: `MerchantReport`, `MerchantShop`, `MerchantReportJob`, `MerchantReportJobDetail`, `MerchantReportResult<T>`, and Zod wire schemas.

- [ ] Write protocol tests for successful payloads, string IDs, pagination defaults, unknown schema preservation, malformed envelopes, and backend error envelopes.
- [ ] Run `pnpm exec vitest run packages/downstream/merchant-report/tests/protocol.spec.ts`; expect missing-package failure.
- [ ] Scaffold the package following `packages/experimental/client-ui-environment` Host/Client faces and implement the pure wire codecs.
- [ ] Run the focused test; expect pass.
- [ ] Run `pnpm exec tsc -b packages/downstream/merchant-report/tsconfig.json`; expect pass.

### Task 2: Host HTTP Client and Remote Service

**Files:**
- Create: `packages/downstream/merchant-report/src/client.ts`
- Create: `packages/downstream/merchant-report/src/index.ts`
- Create: `packages/downstream/merchant-report/src/client/index.ts`
- Create: `packages/downstream/merchant-report/tests/service.spec.ts`
- Create: `packages/downstream/merchant-report/tests/remote.spec.ts`

**Interfaces:**
- Consumes: Task 1 codecs; `enterpriseAccount.resolveAccessTokenForOrigin()` and `renewAccessTokenForOrigin()`; Client `ctx.remote.$mount()`.
- Produces: `ctx.merchantReport` with the six methods from the spec and generated `ctx.remote.merchantReport`.

- [ ] Write service tests for report selection, shop mapping, submit body/idempotency, job pagination/filtering, task detail, backend error code preservation, timeout, and exactly one 401 refresh.
- [ ] Run the service and Remote tests; expect missing implementation failures.
- [ ] Implement the HTTP client and `MerchantReportService` with typed results; implement the Client half that mounts the generated Remote contribution.
- [ ] Run the focused tests and Typert generation; expect pass.

### Task 3: Installable Bundle

**Files:**
- Create: `packages/downstream/merchant-report-bundle/package.json`
- Create: `packages/downstream/merchant-report-bundle/cordis.patch.yml`
- Create: `packages/downstream/merchant-report-bundle/src/index.ts`
- Create: `packages/downstream/merchant-report-bundle/tests/profile-patch.spec.ts`
- Modify: `packages/downstream/README.md`

**Interfaces:**
- Consumes: Task 1 and Task 2 package names.
- Produces: a profile layer that mounts `merchant-report` and `merchant-report-ui`, adds `merchant-report` to `typert-loader`, and reads `DSH_MERCHANT_REPORT_API_BASE`.

- [ ] Write a bundle patch test asserting both rows, required API-base binding, dependencies, and Typert registration.
- [ ] Run the focused test; expect missing-package failure.
- [ ] Implement the bundle manifest and patch.
- [ ] Run the focused test; expect pass.

### Task 4: Report Center Shell and Catalog

**Files:**
- Create: `packages/downstream/merchant-report-ui/package.json`
- Create: `packages/downstream/merchant-report-ui/tsconfig.json`
- Create: `packages/downstream/merchant-report-ui/tsdown.config.ts`
- Create: `packages/downstream/merchant-report-ui/src/index.ts`
- Create: `packages/downstream/merchant-report-ui/src/client/index.ts`
- Create: `packages/downstream/merchant-report-ui/src/client/ReportCenterPage.tsx`
- Create: `packages/downstream/merchant-report-ui/src/client/ReportCenterPage.module.css`
- Create: `packages/downstream/merchant-report-ui/src/client/report-center-store.ts`
- Create: `packages/downstream/merchant-report-ui/src/client/locales.ts`
- Create: `packages/downstream/merchant-report-ui/tests/report-center-page.client.spec.tsx`
- Create: `packages/downstream/merchant-report-ui/tests/apply.client.spec.ts`
- Modify: `tsconfig.client.json`
- Modify: `packages/client/README.md`

**Interfaces:**
- Consumes: `ctx.remote.merchantReport` generated by Tasks 1-3.
- Produces: `sidebar.panellist` entry and keyed `main` page with `报表` and `运行记录` tabs, search, and used-only filtering.

- [ ] Write registration and presentation tests for sidebar/main contributions, keyboard tab switching, search, used-only filtering, loading, empty, and retained-data refresh failure.
- [ ] Run the focused tests; expect missing implementation failures.
- [ ] Implement the package shell, store, localized copy, and catalog views using shared primitives and tokens.
- [ ] Run the focused tests; expect pass.

### Task 5: Report Detail and Selection

**Files:**
- Create: `packages/downstream/merchant-report-ui/src/client/ReportDetail.tsx`
- Create: `packages/downstream/merchant-report-ui/src/client/report-detail.ts`
- Create: `packages/downstream/merchant-report-ui/tests/report-detail.client.spec.tsx`
- Modify: `packages/downstream/merchant-report-ui/src/client/ReportCenterPage.tsx`
- Modify: `packages/downstream/merchant-report-ui/src/client/ReportCenterPage.module.css`
- Modify: `packages/downstream/merchant-report-ui/src/client/locales.ts`

**Interfaces:**
- Consumes: selected report and `setReportSelected` callback.
- Produces: detail panel with usage switch, latest-run summary, loading state, duplicate-activation guard, and server-refresh behavior.

- [ ] Write tests for selecting `使用此报表`, failed selection rollback, duplicate clicks, unselected generate blocking, and detail adaptation below 768px.
- [ ] Run the focused tests; expect failures.
- [ ] Implement the detail panel and responsive single-column navigation.
- [ ] Run the focused tests; expect pass.

### Task 6: Dynamic Generation Form

**Files:**
- Create: `packages/downstream/merchant-report-ui/src/client/parameter-form.ts`
- Create: `packages/downstream/merchant-report-ui/src/client/GenerateReport.tsx`
- Create: `packages/downstream/merchant-report-ui/tests/parameter-form.spec.ts`
- Create: `packages/downstream/merchant-report-ui/tests/generate-report.client.spec.tsx`
- Modify: `packages/downstream/merchant-report-ui/src/client/ReportCenterPage.tsx`
- Modify: `packages/downstream/merchant-report-ui/src/client/locales.ts`

**Interfaces:**
- Consumes: `MerchantReport.parameterSchema`, shops, and `submitJob`.
- Produces: a form state model, schema-to-field renderer, JSON fallback, request-ID lifecycle, validation, and retained failure state.

- [ ] Write tests for nested date range, text, number, boolean, enum, unknown JSON, missing required values, shop selection, successful submit, and failed retry reusing `requestId`.
- [ ] Run the focused tests; expect failures.
- [ ] Implement the schema mapper and form with shared controls and localized validation.
- [ ] Run the focused tests; expect pass.

### Task 7: Job List and Artifact Detail

**Files:**
- Create: `packages/downstream/merchant-report-ui/src/client/JobList.tsx`
- Create: `packages/downstream/merchant-report-ui/src/client/JobDetail.tsx`
- Create: `packages/downstream/merchant-report-ui/src/client/job-list.ts`
- Create: `packages/downstream/merchant-report-ui/tests/job-list.client.spec.tsx`
- Create: `packages/downstream/merchant-report-ui/tests/job-detail.client.spec.tsx`
- Modify: `packages/downstream/merchant-report-ui/src/client/ReportCenterPage.tsx`
- Modify: `packages/downstream/merchant-report-ui/src/client/locales.ts`

**Interfaces:**
- Consumes: job list/detail Remote methods and shop names.
- Produces: status filters, manual refresh, empty/error states, frozen input display, retry action, and HTTP(S)-only artifact actions.

- [ ] Write tests for status filters, pagination, refresh, all four statuses, failed retry, artifact filtering, and long values at 390px.
- [ ] Run the focused tests; expect failures.
- [ ] Implement job list/detail and artifact actions.
- [ ] Run the focused tests; expect pass.

### Task 8: Composition, Documentation, and Browser Scenario

**Files:**
- Create: `packages/downstream/merchant-report/README.md`
- Create: `packages/downstream/merchant-report/README.zh.md`
- Create: `packages/downstream/merchant-report-ui/README.md`
- Create: `packages/downstream/merchant-report-ui/README.zh.md`
- Create: `packages/downstream/merchant-report-bundle/README.md`
- Create: `packages/downstream/merchant-report-bundle/README.zh.md`
- Create: `apps/web/tests/report-center.e2e.ts`
- Create: `apps/web/tests/fixtures/report-center.patch.yml`
- Modify: `packages/downstream/README.md`
- Modify: `packages/client/README.md`
- Modify: `packages/downstream/merchant-report-bundle/cordis.patch.yml`

**Interfaces:**
- Consumes: all prior tasks.
- Produces: installable composition and user-visible browser coverage.

- [ ] Write the browser scenario for catalog, selection, generation, queued/running/success states, and downloads with a mocked HTTP boundary.
- [ ] Run the scenario; expect missing composition failure.
- [ ] Finish bundle composition, package documentation, localization, and generated references.
- [ ] Run the scenario; expect pass.

### Task 9: Verification

**Files:**
- Modify only files required by verification failures.

- [ ] Run `pnpm exec vitest run packages/downstream/merchant-report packages/downstream/merchant-report-bundle packages/downstream/merchant-report-ui`; expect pass.
- [ ] Run `pnpm run test:gui`; expect pass.
- [ ] Run `pnpm run build:artifacts` followed by `pnpm run build:check`; expect pass.
- [ ] Run `pnpm run test:docs` after README changes; expect pass.
- [ ] Run `git diff --check`; expect no output.
- [ ] Review the complete diff for token literals, runtime cross-feature imports, polling, and request-ID misuse.
