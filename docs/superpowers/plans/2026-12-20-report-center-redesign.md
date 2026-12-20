# Report Center Redesign Implementation Plan

English | [中文](2026-12-20-report-center-redesign.zh.md)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the merchant report center as a stable list-detail workspace with single-shop generation, run-history detail, and an artifact-to-conversation path, using only fields the current API returns.

**Architecture:** Client presentation and interaction remain in `merchant-report-ui`. Host-only download and local-file materialization stay in `merchant-report` behind the existing Remote namespace. No upstream runtime code changes; any unavoidable upstream edit goes through `upstream-patches`.

**Tech Stack:** TypeScript, React, CSS Modules, Cordis, Typert Remote, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-20-report-center-redesign.md`

## Global Constraints

- Runtime changes live under `packages/downstream` and register through the existing packages.
- Do not modify `apps/`, `packages/client/`, or other upstream runtime paths directly.
- Use shared UI primitives, semantic `--dsw-*` tokens, and typed locale dictionaries.
- Keep `shopIds` as a one-element array; never send zero or multiple IDs.
- Do not add date presets or latest-run fields the API does not provide.
- Do not add timed-report source markers.
- Keep status updates manual; no polling.

## Review Focus

- A report that is not enabled must show a disabled generate action and explain why.
- A shop whose status is not `ENABLED` must remain visible but unselectable.
- A failed submit must keep the selected shop, the entered parameters, and the same `requestId`.
- A job whose `finishedAt` is missing must show a missing-duration placeholder instead of a broken date.
- A 390px viewport must keep the selected report's generate action reachable without horizontal page scroll.

---

### Task 1: Single-select shop submission

**Files:**
- Modify: `packages/downstream/merchant-report-ui/src/client/GenerateReport.tsx`
- Modify: `packages/downstream/merchant-report-ui/src/client/ReportCenterPage.module.css`
- Modify: `packages/downstream/merchant-report-ui/src/client/locales.ts`
- Modify: `packages/downstream/merchant-report-ui/tests/generate-report.client.spec.tsx`

**Interfaces:**
- Consumes: `MerchantShop`, `MerchantReportSubmit`.
- Produces: submit calls with `shopIds: [selectedShopId]`.

- [ ] **Step 1: Update the shop tests to assert a single selected shop**

Change the success test to click one shop, assert `onSubmit` receives `shopIds: ['shop-1']`, and add a test that selecting a second shop replaces the first.

- [ ] **Step 2: Run the focused test and expect failure**

Run: `pnpm exec vitest run packages/downstream/merchant-report-ui/tests/generate-report.client.spec.tsx`

Expected: FAIL because the component still submits multi-select state.

- [ ] **Step 3: Implement `selectedShopId` state and a radio shop list in `GenerateReport.tsx`**

Replace the `shopIds` array state with `selectedShopId: string | undefined`. Render each enabled shop as a native radio with an accessible label. Submit `shopIds: [selectedShopId]`.

- [ ] **Step 4: Add single-select styles to `ReportCenterPage.module.css`**

Add keyed `shopOption`, `shopOptionSelected`, `shopOptionDisabled`, `shopRadio`, `shopName`, and `shopStatus` classes. Do not use `:has()`.

- [ ] **Step 5: Update `form.selectShop` and add availability copy in `locales.ts`**

English: `Select one shop`, `Available`, `Unavailable`. Chinese: `请选择一家店铺`, `可用`, `不可选`.

- [ ] **Step 6: Run the focused test and expect pass**

Run: `pnpm exec vitest run packages/downstream/merchant-report-ui/tests/generate-report.client.spec.tsx`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add packages/downstream/merchant-report-ui/src/client/GenerateReport.tsx packages/downstream/merchant-report-ui/src/client/ReportCenterPage.module.css packages/downstream/merchant-report-ui/src/client/locales.ts packages/downstream/merchant-report-ui/tests/generate-report.client.spec.tsx
git commit -m "feat(report-center): select one shop per report job"
```

### Task 2: Stable catalog list and detail

**Files:**
- Modify: `packages/downstream/merchant-report-ui/src/client/ReportCenterPage.tsx`
- Modify: `packages/downstream/merchant-report-ui/src/client/ReportCenterPage.module.css`
- Modify: `packages/downstream/merchant-report-ui/src/client/ReportDetail.tsx`
- Modify: `packages/downstream/merchant-report-ui/src/client/locales.ts`
- Modify: `packages/downstream/merchant-report-ui/tests/report-center-page.client.spec.tsx`
- Modify: `packages/downstream/merchant-report-ui/tests/report-detail.client.spec.tsx`

**Interfaces:**
- Consumes: `ReportCatalogSnapshot` and the existing `setReportSelected` action.
- Produces: a stable two-column page whose detail opens without changing the list column width.

- [ ] **Step 1: Write tests for stable layout and enable-state copy**

Assert the report rows show `已启用` or `未启用`, the detail switch reads `启用此报表`, and the generate action is disabled until `selected` is true.

- [ ] **Step 2: Run the focused tests and expect failure**

Run: `pnpm exec vitest run packages/downstream/merchant-report-ui/tests/report-center-page.client.spec.tsx packages/downstream/merchant-report-ui/tests/report-detail.client.spec.tsx`

Expected: FAIL on the new copy and removed latest-run assertions.

- [ ] **Step 3: Replace the report row with name, description, and status tag in `ReportCenterPage.tsx`**

Remove the per-report icon differentiation and the latest-run summary. Add a stable grid that reserves the detail column on desktop.

- [ ] **Step 4: Move the enable switch into a dedicated status card in `ReportDetail.tsx`**

Keep the switch semantics. Remove the latest-run section and its props. Show `启用此报表` and the generation gate copy.

- [ ] **Step 5: Run the focused tests and expect pass**

Run: `pnpm exec vitest run packages/downstream/merchant-report-ui/tests/report-center-page.client.spec.tsx packages/downstream/merchant-report-ui/tests/report-detail.client.spec.tsx`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/downstream/merchant-report-ui/src/client/ReportCenterPage.tsx packages/downstream/merchant-report-ui/src/client/ReportCenterPage.module.css packages/downstream/merchant-report-ui/src/client/ReportDetail.tsx packages/downstream/merchant-report-ui/src/client/locales.ts packages/downstream/merchant-report-ui/tests/report-center-page.client.spec.tsx packages/downstream/merchant-report-ui/tests/report-detail.client.spec.tsx
git commit -m "feat(report-center): stabilize catalog list and detail"
```

### Task 3: Schema-only generation sheet

**Files:**
- Modify: `packages/downstream/merchant-report-ui/src/client/GenerateReport.tsx`
- Modify: `packages/downstream/merchant-report-ui/src/client/ReportCenterPage.module.css`
- Modify: `packages/downstream/merchant-report-ui/tests/generate-report.client.spec.tsx`
- Modify: `packages/downstream/merchant-report-ui/tests/parameter-form.client.spec.ts`

**Interfaces:**
- Consumes: `MerchantReport.parameterSchema` and the shop list.
- Produces: the same parameter fields as today, presented in a 560px right sheet with a submission summary.

- [ ] **Step 1: Write tests that reject date presets and require the summary**

Assert the date-range field renders two date inputs only, and the summary contains the selected report name and one shop.

- [ ] **Step 2: Run the focused tests and expect failure**

Run: `pnpm exec vitest run packages/downstream/merchant-report-ui/tests/generate-report.client.spec.tsx packages/downstream/merchant-report-ui/tests/parameter-form.client.spec.ts`

Expected: FAIL because no summary exists.

- [ ] **Step 3: Add the generation sheet layout and summary in `GenerateReport.tsx` and its CSS**

Use the existing `aside.detail` sheet. Render schema fields in the existing order. Add the summary card before the footer.

- [ ] **Step 4: Run the focused tests and expect pass**

Run: `pnpm exec vitest run packages/downstream/merchant-report-ui/tests/generate-report.client.spec.tsx packages/downstream/merchant-report-ui/tests/parameter-form.client.spec.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/downstream/merchant-report-ui/src/client/GenerateReport.tsx packages/downstream/merchant-report-ui/src/client/ReportCenterPage.module.css packages/downstream/merchant-report-ui/tests/generate-report.client.spec.tsx packages/downstream/merchant-report-ui/tests/parameter-form.client.spec.ts
git commit -m "feat(report-center): present schema-only generation sheet"
```

### Task 4: Run-history table and detail

**Files:**
- Modify: `packages/downstream/merchant-report-ui/src/client/JobList.tsx`
- Modify: `packages/downstream/merchant-report-ui/src/client/JobDetail.tsx`
- Modify: `packages/downstream/merchant-report-ui/src/client/job-list.ts`
- Modify: `packages/downstream/merchant-report-ui/src/client/ReportCenterPage.module.css`
- Modify: `packages/downstream/merchant-report-ui/src/client/locales.ts`
- Modify: `packages/downstream/merchant-report-ui/tests/job-list.client.spec.tsx`
- Modify: `packages/downstream/merchant-report-ui/tests/job-detail.client.spec.tsx`

**Interfaces:**
- Consumes: `MerchantReportJob`, `MerchantReportJobDetail`, and the shop catalog.
- Produces: a table with report name, submitted time, duration, and status; a detail panel with shops, parameters, and artifacts.

- [ ] **Step 1: Add duration and missing-finish tests**

Compute duration from `createdAt` and `finishedAt`. Assert missing `finishedAt` renders `—`.

- [ ] **Step 2: Run the focused tests and expect failure**

Run: `pnpm exec vitest run packages/downstream/merchant-report-ui/tests/job-list.client.spec.tsx packages/downstream/merchant-report-ui/tests/job-detail.client.spec.tsx`

Expected: FAIL on duration copy.

- [ ] **Step 3: Convert the job list to a keyed table and update the detail metadata**

Keep status filters and manual refresh. Show only list fields in the table and detail fields after `getJob`.

- [ ] **Step 4: Run the focused tests and expect pass**

Run: `pnpm exec vitest run packages/downstream/merchant-report-ui/tests/job-list.client.spec.tsx packages/downstream/merchant-report-ui/tests/job-detail.client.spec.tsx`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/downstream/merchant-report-ui/src/client/JobList.tsx packages/downstream/merchant-report-ui/src/client/JobDetail.tsx packages/downstream/merchant-report-ui/src/client/job-list.ts packages/downstream/merchant-report-ui/src/client/ReportCenterPage.module.css packages/downstream/merchant-report-ui/src/client/locales.ts packages/downstream/merchant-report-ui/tests/job-list.client.spec.tsx packages/downstream/merchant-report-ui/tests/job-detail.client.spec.tsx
git commit -m "feat(report-center): present run history as table and detail"
```

### Task 5: Create-report entry points

**Files:**
- Modify: `packages/downstream/merchant-report-ui/src/client/ReportCenterPage.tsx`
- Modify: `packages/downstream/merchant-report-ui/src/client/index.ts`
- Modify: `packages/downstream/merchant-report-ui/src/client/locales.ts`
- Modify: `packages/downstream/merchant-report-ui/tests/report-center-page.client.spec.tsx`
- Modify: `packages/downstream/merchant-report-ui/tests/apply.client.spec.ts`

**Interfaces:**
- Consumes: two new injected actions, `onCreateByChat` and `onCreateBySchedule`.
- Produces: a split header action with the two labeled entries.

- [ ] **Step 1: Write tests for the two header entries and their labels**

Assert `通过对话创建` and `定时生成` are rendered and invoke their respective callbacks.

- [ ] **Step 2: Run the focused tests and expect failure**

Run: `pnpm exec vitest run packages/downstream/merchant-report-ui/tests/report-center-page.client.spec.tsx packages/downstream/merchant-report-ui/tests/apply.client.spec.ts`

Expected: FAIL because the actions do not exist.

- [ ] **Step 3: Add the injected actions and the split header menu**

Identify the shell action that opens a new Session and the action that opens the automation task page. Wire them through `injected()`. Do not create a report configuration form.

- [ ] **Step 4: Run the focused tests and expect pass**

Run: `pnpm exec vitest run packages/downstream/merchant-report-ui/tests/report-center-page.client.spec.tsx packages/downstream/merchant-report-ui/tests/apply.client.spec.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/downstream/merchant-report-ui/src/client/ReportCenterPage.tsx packages/downstream/merchant-report-ui/src/client/index.ts packages/downstream/merchant-report-ui/src/client/locales.ts packages/downstream/merchant-report-ui/tests/report-center-page.client.spec.tsx packages/downstream/merchant-report-ui/tests/apply.client.spec.ts
git commit -m "feat(report-center): add create-report entry points"
```

### Task 6: Materialize an artifact and add it to a conversation

**Files:**
- Modify: `packages/downstream/merchant-report/src/types.ts`
- Modify: `packages/downstream/merchant-report/src/client.ts`
- Modify: `packages/downstream/merchant-report/src/index.ts`
- Modify: `packages/downstream/merchant-report/tests/service.spec.ts`
- Modify: `packages/downstream/merchant-report-ui/src/client/JobDetail.tsx`
- Modify: `packages/downstream/merchant-report-ui/src/client/index.ts`
- Modify: `packages/downstream/merchant-report-ui/src/client/locales.ts`
- Modify: `packages/downstream/merchant-report-ui/tests/job-detail.client.spec.tsx`

**Interfaces:**
- Consumes: `MerchantReportArtifact`, `ctx.fs`, the current Session directory, and the existing file-reference insertion path.
- Produces: `materializeArtifact({ sessionId, jobId, artifactType, fileName }): Promise<MerchantReportResult<{ path: string }>>` on `ctx.remote.merchantReport`.

- [ ] **Step 1: Locate the exact Session and file-reference wiring**

Read the working-directory service, the Remote invocation model, and `ui-reference` to confirm how a Host method names the caller's Session and how the Client inserts a `@path` reference into a draft. Record the exact call signatures before writing code.

- [ ] **Step 2: Write Host tests for download, path containment, and byte write**

Assert the method fetches `downloadUrl`, resolves a destination inside the Session directory, writes bytes through `ctx.fs.writeBytes`, and returns the path. Assert unsafe or non-HTTP URLs fail without writing.

- [ ] **Step 3: Run the Host tests and expect failure**

Run: `pnpm exec vitest run packages/downstream/merchant-report/tests/service.spec.ts`

Expected: FAIL because the method does not exist.

- [ ] **Step 4: Implement `materializeArtifact` in the Host service**

Add the method to the typed Remote namespace. Keep token handling in `MerchantReportApi`. Use `ctx.fs.writeBytes` and return the display path.

- [ ] **Step 5: Run the Host tests and expect pass**

Run: `pnpm exec vitest run packages/downstream/merchant-report/tests/service.spec.ts`

Expected: PASS.

- [ ] **Step 6: Add client tests for add-to-conversation actions**

Assert each artifact shows `添加到对话`, and selecting an action calls the new injected action with the artifact path.

- [ ] **Step 7: Run the client tests and expect failure**

Run: `pnpm exec vitest run packages/downstream/merchant-report-ui/tests/job-detail.client.spec.tsx`

Expected: FAIL because the action does not exist.

- [ ] **Step 8: Implement the artifact action and reference insertion in `JobDetail.tsx` and `index.ts`**

Materialize first, then call the existing reference insertion path. Do not copy artifact bytes into the prompt.

- [ ] **Step 9: Run the client tests and expect pass**

Run: `pnpm exec vitest run packages/downstream/merchant-report-ui/tests/job-detail.client.spec.tsx`

Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add packages/downstream/merchant-report packages/downstream/merchant-report-ui
git commit -m "feat(report-center): add generated artifacts to conversations"
```

### Task 7: Verification

**Files:**
- Modify only files required by verification failures.

- [ ] **Step 1: Run the downstream package tests**

Run: `pnpm exec vitest run packages/downstream/merchant-report packages/downstream/merchant-report-ui`

Expected: PASS.

- [ ] **Step 2: Run typecheck and build checks for the touched packages**

Run: `pnpm exec tsc -b packages/downstream/merchant-report/tsconfig.json packages/downstream/merchant-report-ui/tsconfig.json`

Expected: PASS.

- [ ] **Step 3: Run `pnpm run test:docs`**

Expected: PASS.

- [ ] **Step 4: Run `git diff --check`**

Expected: no output.

- [ ] **Step 5: Review the diff for downstream-boundary compliance**

Confirm no runtime change appears outside `packages/downstream`.
