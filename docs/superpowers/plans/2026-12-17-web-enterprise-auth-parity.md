# DSH Web Enterprise Authentication Parity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make DSH Web use the same enterprise OIDC account, model gateway, and account-scoped Session/storage as Desktop, reusing an existing Desktop login.

**Architecture:** The default Web profile gains the existing enterprise authentication bundle. A downstream keyring reader verifies and resolves the account scope from the stored enterprise session before the CLI evaluates profile storage configuration, and the profile boot applies that scope only when the enterprise bundle is selected and no explicit scope exists.

**Tech Stack:** TypeScript, Cordis profile boot, `@napi-rs/keyring`, Vitest, Windows Credential Manager.

**Spec:** [DSH Web 与桌面端企业认证一致性设计](../specs/2026-12-17-web-enterprise-auth-parity-design.md)

## Global Constraints

- All enterprise authentication logic remains under `packages/downstream`; upstream changes are limited to audited manifest-owned patches.
- Never hand-edit files under `upstream-patches/patches`; regenerate them with `pnpm exec tsx scripts/downstream/generate-upstream-patches.ts`.
- Account scope is derived from `SHA-256(issuer + NUL + userId)` and must match `EnterpriseAccount.getAccountScope()`.
- Explicit `DSH_ACCOUNT_SCOPE` always wins.
- Scope resolution runs only when the selected profile actually loaded `@deepseek-ai/dsh-enterprise-auth-bundle`.
- No Web login UI or cross-process account-change watcher is added.
- Preserve existing pair records and regenerate them with `pnpm run verify-translation-pairing --write <English file>` after bilingual edits.

## Review Focus

- A Web profile with optional bundles keeps those bundles while the exact old default tuple upgrades to the new template.
- A stored grant from another issuer or malformed payload must not silently place Web data in another account directory.
- `DSH_ACCOUNT_SCOPE` supplied by the launcher or environment must never be overwritten.
- Keyring access failure must stop startup before storage roots open.
- A profile without the enterprise bundle must not touch Keyring or inherit another profile's enterprise scope.

---

### Task 1: Put Enterprise Authentication in the Default Web Profile

**Files:**
- Modify: `packages/util/official-bundles/src/bundles.ts`
- Test: `packages/util/official-bundles/tests/official-bundles.spec.ts`
- Test: `packages/boot/app-boot/tests/profile.spec.ts`
- Modify: `upstream-patches/manifest.json`
- Regenerate: `upstream-patches/patches/10-profile-integration.patch`

**Interfaces:**
- Consumes: `PROFILE_TEMPLATES`, `INSTALLATION_OWNED_PROFILE_TUPLES`.
- Produces: Web template bundles `['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', '@deepseek-ai/dsh-enterprise-auth-bundle']`; old tuple migration `web: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app']`.

- [ ] **Step 1: Update the profile tests first**

Assert that `PROFILE_TEMPLATES.web.bundles` equals the new three-bundle list.

Add an app-boot test that initializes a Web profile with the old two-bundle tuple, loads it, and asserts replacement with the new template. Add a second custom Web profile with an extra bundle and assert its exact custom list is preserved.

- [ ] **Step 2: Run the tests and confirm failure**

Run: `pnpm exec vitest run packages/util/official-bundles/tests/official-bundles.spec.ts packages/boot/app-boot/tests/profile.spec.ts`

Expected: FAIL because the Web template and old tuple migration do not contain the enterprise bundle.

- [ ] **Step 3: Update the profile template and migration data**

Add `@deepseek-ai/dsh-enterprise-auth-bundle` after `@deepseek-ai/dsh-web-app` in the Web template and add the old Web tuple to `INSTALLATION_OWNED_PROFILE_TUPLES`.

Update patch `10-profile-integration` title and concern to cover Web and Desktop default profile composition, then regenerate patches.

- [ ] **Step 4: Run focused tests and patch checks**

Run: `pnpm exec vitest run packages/util/official-bundles/tests/official-bundles.spec.ts packages/boot/app-boot/tests/profile.spec.ts`

Run: `pnpm run verify-upstream-patches`

Expected: Both commands pass.

- [ ] **Step 5: Commit**

```bash
git add packages/util/official-bundles/src/bundles.ts packages/util/official-bundles/tests/official-bundles.spec.ts \
  packages/boot/app-boot/tests/profile.spec.ts upstream-patches/manifest.json \
  upstream-patches/patches/10-profile-integration.patch
git commit -m "feat: enable enterprise authentication in web profile"
```

### Task 2: Resolve the Stored Enterprise Account Scope

**Files:**
- Modify: `packages/downstream/credentials-keyring/src/index.ts`
- Test: `packages/downstream/credentials-keyring/tests/sync-record.spec.ts`
- Modify: `packages/downstream/enterprise-account/src/index.ts`
- Test: `packages/downstream/enterprise-account/tests/account-scope.spec.ts`
- Modify: `packages/downstream/enterprise-auth-bundle/src/index.ts`
- Modify: `packages/downstream/enterprise-auth-bundle/cordis.patch.yml`
- Modify: `packages/downstream/enterprise-auth-bundle/package.json`
- Test: `packages/downstream/enterprise-auth-bundle/tests/account-scope.spec.ts`

**Interfaces:**
- Produces: `readCredentialRecordSync(key: CredentialKey, service?: string): CredentialRecord | undefined` from `dsh-credentials-keyring`; it uses the existing keyring service default, reads the synchronous entry, and runs the existing serialized record validation.
- Produces: `enterpriseAccountScopeFromRecord(record: CredentialRecord | undefined, issuer: string, clientId: string): string | null` from `dsh-enterprise-account`; it throws for a non-grant or invalid stored session and returns `null` when the stored issuer or client ID does not match the current configuration.
- Produces: `resolveStoredEnterpriseAccountScope(issuer: string, clientId?: string): string | null` from `dsh-enterprise-auth-bundle`; it reads `enterprise-account/session` through the default keyring service and delegates issuer/client validation and hashing to `enterpriseAccountScopeFromRecord`.

- [ ] **Step 1: Write failing tests for the three boundaries**

Mock only the native keyring entry in the credentials-keyring test. Assert absent password returns `undefined`, a serialized grant parses, and invalid JSON fails.

In the enterprise-account test, pass a grant with a known issuer, client ID, and user ID and assert the literal SHA-256 scope. Assert missing records and mismatched issuer or client ID return `null`; invalid payload and non-grant records throw. Assert the service's own session read also treats an issuer/client mismatch as signed out before refresh or model access.

In the bundle test, mock `readCredentialRecordSync` and assert `resolveStoredEnterpriseAccountScope(issuer, clientId)` reads the enterprise session key exactly once and passes both expected values to the real scope helper; assert a missing record returns `null`.

- [ ] **Step 2: Run tests and confirm failure**

Run: `pnpm exec vitest run packages/downstream/credentials-keyring/tests/sync-record.spec.ts packages/downstream/enterprise-account/tests/account-scope.spec.ts packages/downstream/enterprise-auth-bundle/tests/account-scope.spec.ts`

Expected: FAIL because the exports do not exist.

- [ ] **Step 3: Implement the synchronous read and scope derivation**

Add the synchronous reader beside the existing keyring provider, reusing its record parser. Extract the existing stored-session parsing and scope hash into `enterpriseAccountScopeFromRecord` and make `EnterpriseAccount.getAccountScope()` call it so the two paths cannot drift.

Add `resolveStoredEnterpriseAccountScope` to the bundle composition package. Remove the redundant explicit `service` setting from the bundle patch so both reader and provider use the credentials-keyring default. Add `@deepseek-ai/dsh-credentials` as a direct bundle dependency for the branded key construction.

- [ ] **Step 4: Run focused tests and coverage**

Run: `pnpm exec vitest run packages/downstream/credentials-keyring/tests packages/downstream/enterprise-account/tests packages/downstream/enterprise-auth-bundle/tests --coverage --coverage.include='packages/downstream/credentials-keyring/src/**' --coverage.include='packages/downstream/enterprise-account/src/**' --coverage.include='packages/downstream/enterprise-auth-bundle/src/**'`

Expected: All tests pass with 100% coverage for the included source.

- [ ] **Step 5: Commit**

```bash
git add packages/downstream/credentials-keyring packages/downstream/enterprise-account \
  packages/downstream/enterprise-auth-bundle
git commit -m "feat: resolve stored enterprise account scope"
```

### Task 3: Apply the Stored Scope Before Profile Configuration

**Files:**
- Modify: `apps/cli/src/profile-boot.ts`
- Test: `apps/cli/tests/resolved-profile-boot.spec.ts`
- Modify: `upstream-patches/manifest.json`
- Regenerate: `upstream-patches/patches/17-web-enterprise-profile-boot.patch`

**Interfaces:**
- Consumes: `resolveStoredEnterpriseAccountScope(): string | null` from Task 2.
- Produces: Before `boot(...)` reads profile patches, `process.env.DSH_ACCOUNT_SCOPE` is set to the resolved scope only when the loaded profile contains `@deepseek-ai/dsh-enterprise-auth-bundle` and `options.environment.get('DSH_ACCOUNT_SCOPE')` is absent.

- [ ] **Step 1: Add failing CLI startup tests**

In `resolved-profile-boot.spec.ts`, mock `resolveStoredEnterpriseAccountScope`.

Add tests asserting:

- A profile containing the enterprise bundle receives the resolved scope in `process.env` before `boot` is called.
- An explicit launch-environment `DSH_ACCOUNT_SCOPE` is not overwritten.
- A profile without the enterprise bundle does not call the resolver.

- [ ] **Step 2: Run tests and confirm failure**

Run: `pnpm exec vitest run apps/cli/tests/resolved-profile-boot.spec.ts`

Expected: FAIL because profile boot does not resolve or set the stored scope.

- [ ] **Step 3: Wire the resolver into profile boot**

After `composeProfile` returns and before `boot`, inspect `composed.profile.layers`. If the enterprise bundle loaded and the launch snapshot has no `DSH_ACCOUNT_SCOPE`, read the configured issuer and client ID from the launch snapshot, call `resolveStoredEnterpriseAccountScope(issuer, clientId)`, and assign a returned scope to `process.env.DSH_ACCOUNT_SCOPE`; a thrown keyring or record error propagates and stops boot. When the issuer is absent, leave the plugin's existing required-configuration failure to stop boot.

Do not change the launch-environment snapshot or overwrite an explicit scope.

Add manifest patch `17-web-enterprise-profile-boot` with one owner for `apps/cli/src/profile-boot.ts` and `apps/cli/tests/resolved-profile-boot.spec.ts`, then regenerate patches.

- [ ] **Step 4: Run CLI tests and isolation checks**

Run: `pnpm exec vitest run apps/cli/tests/resolved-profile-boot.spec.ts`

Run: `pnpm run verify-downstream-boundary`

Run: `pnpm run verify-upstream-patches`

Expected: All commands pass.

- [ ] **Step 5: Commit**

```bash
git add apps/cli/src/profile-boot.ts apps/cli/tests/resolved-profile-boot.spec.ts \
  upstream-patches/manifest.json upstream-patches/patches/17-web-enterprise-profile-boot.patch
git commit -m "feat: reuse enterprise account scope during web boot"
```

### Task 4: Document and Verify Web/Desktop Parity

**Files:**
- Modify: `packages/downstream/enterprise-account/package.json`, `README.md`, `README.zh.md`, `README.i18n.yaml`
- Modify: `packages/downstream/enterprise-auth-bundle/package.json`, `README.md`, `README.zh.md`, `README.i18n.yaml`
- Modify: `docs/enterprise-desktop-authentication.md`, `docs/enterprise-desktop-authentication.zh.md`, sidecar record
- Create: `docs/upgrade-guide/v0.3.0-rc.2/web-enterprise-authentication/guide.md`, `guide.zh.md`, and sidecar record

**Interfaces:**
- Consumes: completed Web profile, stored-session scope reuse, and startup ordering from Tasks 1–3.
- Produces: current-state documentation and migration guidance for the Web authentication change.

- [ ] **Step 1: Update the bilingual package and authentication documentation**

Document that Web and Desktop share the enterprise Keyring record and account scope, that Web reuses an existing login without opening a login page, and that a running Web process must restart after an account change.

Keep all existing Desktop admission and packaging behavior unchanged in the prose.

- [ ] **Step 2: Add the upgrade guide**

Create the paired upgrade guide describing that the default Web profile now disables the built-in DeepSeek account and API-key model routes, reuses an existing Desktop enterprise login, preserves custom Web bundle selections, and requires a restart after an account switch.

Update translation-pair records for every edited pair.

- [ ] **Step 3: Run focused verification**

Run: `pnpm exec vitest run packages/util/official-bundles/tests/official-bundles.spec.ts packages/boot/app-boot/tests/profile.spec.ts apps/cli/tests/resolved-profile-boot.spec.ts packages/downstream/credentials-keyring/tests packages/downstream/enterprise-account/tests packages/downstream/enterprise-auth-bundle/tests`

Run: `pnpm run verify-downstream-boundary`

Run: `pnpm run verify-upstream-patches`

Run: `pnpm run verify-translation-pairing`

Expected: All commands pass.

- [ ] **Step 4: Run build and package checks**

Run: `pnpm run build`

Run: `pnpm run build:check`

Expected: All build gates pass.

- [ ] **Step 5: Verify real reuse on the current machine**

Start Web with the same isolated `DSH_HOME` and enterprise issuer used by the running Desktop, then inspect the Web profile’s resolved `session-persistence-jsonl` and `storage-json` roots without printing credentials.

Expected: Both roots use the same `accounts/<scope>` value returned by the Desktop enterprise account service, and Web is already signed in without a new OIDC attempt.

- [ ] **Step 6: Commit**

```bash
git add packages/downstream/enterprise-account packages/downstream/enterprise-auth-bundle \
  docs/enterprise-desktop-authentication.md docs/enterprise-desktop-authentication.zh.md \
  docs/enterprise-desktop-authentication.i18n.yaml \
  docs/upgrade-guide/v0.3.0-rc.2/web-enterprise-authentication
git commit -m "docs: describe web enterprise authentication parity"
```
