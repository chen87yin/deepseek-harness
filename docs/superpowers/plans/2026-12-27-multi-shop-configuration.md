# Multi-shop Configuration Implementation Plan

English | [中文](2026-12-27-multi-shop-configuration.zh.md)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a Settings section that stores shop login configuration and platform passwords, presents one-time login and Chrome checks, and supplies shop identifiers to triggered collection tasks that invoke the independent login skill before existing `dsh-chrome` queries.

**Architecture:** A downstream Host package owns the local shop document, credential records, Chrome discovery, and the narrow login/status integration contract. A downstream Client package renders one `settings.section` and keeps detected login state only in page memory. A bundle mounts both packages into the shipped Web and Desktop profiles; Schedule persistence and all login/browser behavior remain owned by existing systems.

**Tech Stack:** TypeScript, Cordis plugins and services, generated Typert Remote methods, React, CSS Modules, `ctx.credentials`, the existing Schedule service, atomic JSON storage, Vitest, and the client test runtime.

**Spec:** `docs/superpowers/specs/2026-12-27-multi-shop-configuration-design.md`

## Global Constraints

- Runtime changes remain under `packages/downstream`; profile changes outside that tree require ownership in `upstream-patches/manifest.json` and regenerated patches.
- Do not import, call, or depend on `ecom-agent-bridge` or merchant-report packages.
- Do not implement browser login, CAPTCHA handling, device confirmation, browser control, or platform queries.
- Do not persist login state, Cookies, Tokens, sessions, account digests, browser targets, or query results.
- Save each platform login password through `ctx.credentials` under the `shop-management` scope; never return a saved password to the Client.
- Saving or editing a shop never starts login.
- A manual or scheduled collection trigger invokes the independent login skill first; existing `dsh-chrome` queries run only after that skill reports success.
- Use the existing Schedule service; do not add a scheduler or result database.
- Entering the Settings page performs one login-status inspection per visible shop; it does not poll or persist results.
- Detect only whether Google Chrome is installed and its version; do not read profiles, cookies, history, extensions, or open tabs.
- Follow the repository's TypeScript, Cordis, client-component, localization, styling, documentation, and downstream rules.

## Review Focus

1. A password submitted for create, replacement, failed save, or update-without-password must never appear in a shop response, prompt, error, log, Session, or persisted non-secret document.
2. A failed or unavailable login-status probe must render as unavailable and must never trigger login or appear as logged in.
3. A collection task prompt must contain shop IDs and category IDs without a password, and must name the independent login skill before existing `dsh-chrome` queries.
4. A partially failed create, password replacement, or delete must remain retryable without showing a half-configured shop as usable.
5. Chrome discovery must not confuse an unreadable executable, malformed version output, or another Chromium browser with Google Chrome.

---

### Task 1: Host domain, catalog, and durable shop store

**Files:**
- Create: `packages/downstream/shop-management/package.json`
- Create: `packages/downstream/shop-management/tsconfig.json`
- Create: `packages/downstream/shop-management/tsconfig.host.json`
- Create: `packages/downstream/shop-management/tsconfig.client.json`
- Create: `packages/downstream/shop-management/tsdown.config.ts`
- Create: `packages/downstream/shop-management/src/types.ts`
- Create: `packages/downstream/shop-management/src/catalog.ts`
- Create: `packages/downstream/shop-management/src/store.ts`
- Create: `packages/downstream/shop-management/src/index.ts`
- Test: `packages/downstream/shop-management/tests/store.spec.ts`

**Interfaces:**
- Produces: `ShopId`, `ShopPlatformId`, `CollectionCategoryId`, `ShopRecord`, `ShopDocument`, `CollectionScheduleRecord`.
- Produces: `createShopStore(file: string): ShopStore`, with `load(): Promise<ShopDocument>` and `save(document: ShopDocument): Promise<void>`.
- Produces: stable catalog IDs `taobao-tmall`, `douyin`, `jd`, `pinduoduo`; `merchant`; and the five category IDs in the spec.

- [ ] **Step 1: Add a failing store test**

```ts
it('round-trips non-secret shop records and rejects an unknown document version', async () => {
  const store = createShopStore(join(root, 'shops.json'))
  await store.save(sampleDocument)
  expect(await store.load()).toEqual(sampleDocument)
  await writeFile(join(root, 'shops.json'), '{"version":99,"shops":[],"schedule":null}')
  await expect(store.load()).rejects.toThrow('shop-management: unsupported document version')
})
```

- [ ] **Step 2: Run the store test and confirm it fails**

Run: `pnpm exec vitest run packages/downstream/shop-management/tests/store.spec.ts` — expected: FAIL because the package and `createShopStore` do not exist.

- [ ] **Step 3: Implement the package skeleton, types, stable catalog, and atomic store**

Use `atomicWrite` for replacement, validate the complete persisted document on read, and represent timestamps as canonical ISO strings. Keep `password` out of every type used by `ShopRecord` and `ShopDocument`.

- [ ] **Step 4: Run the store test**

Run: `pnpm exec vitest run packages/downstream/shop-management/tests/store.spec.ts` — expected: PASS.

- [ ] **Step 5: Commit the domain slice**

```bash
git add packages/downstream/shop-management
git commit -m "feat(shop): add durable shop configuration store"
```

### Task 2: Password storage, Host service, and safe Remote methods

**Files:**
- Create: `packages/downstream/shop-management/src/credentials.ts`
- Create: `packages/downstream/shop-management/src/service.ts`
- Modify: `packages/downstream/shop-management/src/index.ts`
- Test: `packages/downstream/shop-management/tests/service.spec.ts`
- Test: `packages/downstream/shop-management/tests/remote.client.spec.ts`

**Interfaces:**
- Consumes: Task 1 `ShopStore`, catalog, and record types.
- Produces: `ShopManagementService` on `ctx.shopManagement`.
- Produces Remote methods `getState()`, `saveShop(request)`, and `deleteShop(id)`.
- Produces Host-only `resolveLoginAccount(shopId): Promise<ResolvedLoginAccount | undefined>` with `{ platformId, accountTypeId, loginAccount, password }`; this method is not `@Remote` and is intended only for the Host-side implementation of the independent login skill.
- Password records use `credentialKey('shop-management', shopId)` and grant payload `{ version: 1, password }`.

- [ ] **Step 1: Write failing service tests**

```ts
it('saves, replaces, and deletes a password without returning it from Client methods', async () => {
  const created = await service.saveShop({ platformId: 'douyin', accountTypeId: 'merchant', shopName: 'A', loginAccount: 'u', password: 'first', categories: ['product-sales'], scheduledCollection: true })
  expect(JSON.stringify(await service.getState())).not.toContain('first')
  await service.saveShop({ ...created, password: 'second' })
  await expect(service.resolveLoginAccount(created.id)).resolves.toMatchObject({ password: 'second' })
  await service.deleteShop(created.id)
  await expect(ctx.credentials.readRecord(credentialKey('shop-management', created.id))).resolves.toBeUndefined()
})
```

```ts
it('keeps the existing password when an edit omits password', async () => {
  await service.saveShop(createWithPassword('saved'))
  await service.saveShop({ ...createRequest, id: shop.id, shopName: 'Renamed' })
  await expect(service.resolveLoginAccount(shop.id)).resolves.toMatchObject({ password: 'saved' })
})
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `pnpm exec vitest run packages/downstream/shop-management/tests/service.spec.ts` — expected: FAIL because password coordination and Remote methods are absent.

- [ ] **Step 3: Implement credential coordination and the service**

On create, write the password first and then the shop record. On failure, retain the shop ID so retry overwrites the same credential record. On delete, stop exposing the shop, delete its credential, then remove the record. Ensure all Client return values omit `password` and Host errors omit credential values.

- [ ] **Step 4: Verify service and generated Remote surface**

Run: `pnpm exec vitest run packages/downstream/shop-management/tests/service.spec.ts packages/downstream/shop-management/tests/remote.client.spec.ts` — expected: PASS.

- [ ] **Step 5: Commit the Host service**

```bash
git add packages/downstream/shop-management
git commit -m "feat(shop): store shop passwords and expose shop management"
```

### Task 3: Login-skill boundary and Schedule integration

**Files:**
- Create: `packages/downstream/shop-management/src/login-integration.ts`
- Create: `packages/downstream/shop-management/src/schedule.ts`
- Modify: `packages/downstream/shop-management/src/service.ts`
- Test: `packages/downstream/shop-management/tests/schedule.spec.ts`
- Test: `packages/downstream/shop-management/tests/login-integration.spec.ts`

**Interfaces:**
- Consumes: Tasks 1-2 records, `resolveLoginAccount`, and the existing `ctx.schedule` service.
- Produces: optional Host service `ctx.shopLoginInspector.inspect({ shopId, platformId, accountTypeId, loginAccount })`, returning `logged-in`, `login-required`, or `unavailable`.
- Produces: `buildCollectionPrompt({ loginSkillName, shops })`, containing only shop IDs, stable platform/category IDs, and the configured login-skill name.
- Produces Remote methods `inspectLoginStatuses()`, `resolveCollectionPrompt(shopIds)`, and `saveCollectionSchedule(request)`.

- [ ] **Step 1: Write failing boundary tests**

```ts
it('builds a trigger prompt without passwords and puts login before platform queries', () => {
  const prompt = buildCollectionPrompt({
    loginSkillName: 'platform-login',
    shops: [{ id: 'shop-1', platformId: 'jd', categories: ['trade-customer'] }],
  })
  expect(prompt).toContain('platform-login')
  expect(prompt).toContain('shop-1')
  expect(prompt).not.toContain('saved-password')
  expect(prompt.indexOf('login')).toBeLessThan(prompt.indexOf('dsh-chrome'))
})
```

```ts
it('creates one Schedule task and updates it when enabled shops change', async () => {
  await service.saveCollectionSchedule({ enabled: true, time: '09:00', timeZone: 'Asia/Shanghai' })
  await service.saveShop(createdShop)
  expect(schedule.create).toHaveBeenCalledOnce()
  expect(schedule.edit).toHaveBeenCalledWith(expect.objectContaining({ action: 'update' }))
})
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `pnpm exec vitest run packages/downstream/shop-management/tests/schedule.spec.ts packages/downstream/shop-management/tests/login-integration.spec.ts` — expected: FAIL because prompt construction, inspection, and schedule coordination are absent.

- [ ] **Step 3: Implement the two Host-only integrations**

Create or update one existing Schedule task with a `new` target. Saving a shop updates that task only when a schedule already exists; it never invokes the login skill. `inspectLoginStatuses()` calls the optional inspector only and returns `unavailable` for missing providers or failed probes. Never write inspection results to the shop document.

- [ ] **Step 4: Run the boundary tests**

Run: `pnpm exec vitest run packages/downstream/shop-management/tests/schedule.spec.ts packages/downstream/shop-management/tests/login-integration.spec.ts` — expected: PASS.

- [ ] **Step 5: Commit the boundary**

```bash
git add packages/downstream/shop-management
git commit -m "feat(shop): connect tasks and login status without owning login"
```

### Task 4: Google Chrome discovery

**Files:**
- Create: `packages/downstream/shop-management/src/chrome.ts`
- Modify: `packages/downstream/shop-management/src/service.ts`
- Test: `packages/downstream/shop-management/tests/chrome.spec.ts`

**Interfaces:**
- Produces: `detectGoogleChrome(internals): Promise<{ installed: false } | { installed: true; version: string }>`.
- Produces Remote method `getChrome()`.
- Internals accept injectable candidate paths, executable stat, and version process execution so platform tests never launch Chrome.

- [ ] **Step 1: Write failing cross-platform discovery tests**

```ts
it.each(['win32', 'darwin', 'linux'] as const)('reports Google Chrome and its version on %s', async (platform) => {
  const result = await detectGoogleChrome(fakeChrome({ platform, version: '139.0.7258.67' }))
  expect(result).toEqual({ installed: true, version: '139.0.7258.67' })
})

it('does not treat Chromium or malformed version output as Google Chrome', async () => {
  await expect(detectGoogleChrome(fakeChrome({ executable: 'chromium', output: 'Chromium 138' }))).resolves.toEqual({ installed: false })
})
```

- [ ] **Step 2: Run the discovery tests and confirm they fail**

Run: `pnpm exec vitest run packages/downstream/shop-management/tests/chrome.spec.ts` — expected: FAIL because discovery does not exist.

- [ ] **Step 3: Implement host-only executable and version discovery**

Search only documented Google Chrome install locations or PATH names for each supported OS, invoke the candidate with `--version`, accept a strict Google Chrome version result, and never inspect a Chrome profile or open browser state.

- [ ] **Step 4: Run the discovery tests**

Run: `pnpm exec vitest run packages/downstream/shop-management/tests/chrome.spec.ts` — expected: PASS.

- [ ] **Step 5: Commit Chrome discovery**

```bash
git add packages/downstream/shop-management
git commit -m "feat(shop): detect installed Google Chrome"
```

### Task 5: Settings package and transient page model

**Files:**
- Create: `packages/downstream/shop-management-ui/package.json`
- Create: `packages/downstream/shop-management-ui/tsconfig.json`
- Create: `packages/downstream/shop-management-ui/tsdown.config.ts`
- Create: `packages/downstream/shop-management-ui/src/index.ts`
- Create: `packages/downstream/shop-management-ui/src/client/index.ts`
- Create: `packages/downstream/shop-management-ui/src/client/model.ts`
- Create: `packages/downstream/shop-management-ui/src/client/locales.ts`
- Test: `packages/downstream/shop-management-ui/tests/model.client.spec.ts`
- Test: `packages/downstream/shop-management-ui/tests/apply.client.spec.ts`

**Interfaces:**
- Consumes: Remote methods from Tasks 2-4.
- Produces: one `settings.section` registration with ID `multi-shop`.
- Produces: page snapshots `{ shops, schedule, loginStatuses, chrome, status, error }`; `loginStatuses` is not persisted and resets on every page entry.

- [ ] **Step 1: Write failing model and registration tests**

```ts
it('loads shops, inspects login statuses once, and detects Chrome once on page entry', async () => {
  await model.enter()
  expect(remote.getState).toHaveBeenCalledOnce()
  expect(remote.inspectLoginStatuses).toHaveBeenCalledOnce()
  expect(remote.detectChrome).toHaveBeenCalledOnce()
})

it('registers one Multi-shop configuration Settings section', async () => {
  expect(slots.entries('settings.section').filter(row => row.options.id === 'multi-shop')).toHaveLength(1)
})
```

- [ ] **Step 2: Run the UI model tests and confirm they fail**

Run: `pnpm exec vitest run packages/downstream/shop-management-ui/tests/model.client.spec.ts packages/downstream/shop-management-ui/tests/apply.client.spec.ts` — expected: FAIL because the UI package does not exist.

- [ ] **Step 3: Implement the package, page model, locale ownership, and Settings registration**

Do not refresh login state on a timer, settings event, or unrelated save. Discard statuses when the section unmounts. Keep save errors and current shop data visible.

- [ ] **Step 4: Run the UI model tests**

Run: `pnpm exec vitest run packages/downstream/shop-management-ui/tests/model.client.spec.ts packages/downstream/shop-management-ui/tests/apply.client.spec.ts` — expected: PASS.

- [ ] **Step 5: Commit the UI model**

```bash
git add packages/downstream/shop-management-ui
git commit -m "feat(shop-ui): add settings model and registration"
```

### Task 6: Settings page, shop editor, schedule dialog, and Chrome card

**Files:**
- Create: `packages/downstream/shop-management-ui/src/client/ShopManagementPage.tsx`
- Create: `packages/downstream/shop-management-ui/src/client/ShopEditor.tsx`
- Create: `packages/downstream/shop-management-ui/src/client/CollectionScheduleDialog.tsx`
- Create: `packages/downstream/shop-management-ui/src/client/ChromeCard.tsx`
- Create: `packages/downstream/shop-management-ui/src/client/ShopManagementPage.module.css`
- Modify: `packages/downstream/shop-management-ui/src/client/index.ts`
- Test: `packages/downstream/shop-management-ui/tests/shop-management-page.client.spec.tsx`
- Test: `packages/downstream/shop-management-ui/tests/shop-editor.client.spec.tsx`
- Test: `packages/downstream/shop-management-ui/tests/chrome-card.client.spec.tsx`

**Interfaces:**
- Consumes: Task 5 snapshot and actions.
- Produces: the list, empty state, filters, search, temporary login-status column, add/edit flow, immediate collection action, shared schedule dialog, dirty-state save footer, Google Chrome card, and explicit rescan action from the supplied design.

- [ ] **Step 1: Write failing user-behavior tests**

```tsx
it('keeps password input local, saves it once, and clears it after success', async () => {
  await user.type(screen.getByLabelText('密码'), 'secret-value')
  await user.click(screen.getByRole('button', { name: '保存账号' }))
  expect(saveShop).toHaveBeenCalledWith(expect.objectContaining({ password: 'secret-value' }))
  expect((screen.getByLabelText('密码') as HTMLInputElement).value).toBe('')
})

it('shows unavailable login state without starting login', async () => {
  renderPageWith({ loginStatuses: { 'shop-1': 'unavailable' } })
  expect(screen.getByText('无法检测')).toBeTruthy()
  expect(startLogin).not.toHaveBeenCalled()
})

it('starts immediate collection with shop identifiers and no password', async () => {
  await user.click(screen.getByRole('menuitem', { name: '立即采集' }))
  expect(startCollection).toHaveBeenCalledWith('shop-1')
  expect(JSON.stringify(startCollection.mock.calls)).not.toContain('saved-password')
})
```

- [ ] **Step 2: Run the component tests and confirm they fail**

Run: `pnpm exec vitest run packages/downstream/shop-management-ui/tests/shop-management-page.client.spec.tsx packages/downstream/shop-management-ui/tests/shop-editor.client.spec.tsx packages/downstream/shop-management-ui/tests/chrome-card.client.spec.tsx` — expected: FAIL because the page and controls do not exist.

- [ ] **Step 3: Implement the UI with shared primitives and theme tokens**

The password field is component-local, required only for create or replacement, never populated on edit, and cleared after settlement. The status column has loading, logged-in, login-required, and unavailable states with no retained value after unmount. Immediate collection requests the Host-built prompt and starts a new conversation; it does not call login or a platform query directly. The Chrome card lists only Google Chrome and calls the one-shot model’s explicit rescan action.

- [ ] **Step 4: Run focused GUI tests and inspect the assembled Settings page**

Run: `pnpm run test:gui` — expected: PASS. Open the assembled Web Settings page in light and dark themes at normal and narrow widths; verify empty, populated, form, disabled, save-failure, status-unavailable, Chrome-missing, and Chrome-installed states.

- [ ] **Step 5: Commit the user interface**

```bash
git add packages/downstream/shop-management-ui
git commit -m "feat(shop-ui): add multi-shop configuration settings"
```

### Task 7: Bundle, profile composition, documentation, and final verification

**Files:**
- Create: `packages/downstream/shop-management-bundle/package.json`
- Create: `packages/downstream/shop-management-bundle/tsconfig.json`
- Create: `packages/downstream/shop-management-bundle/src/index.ts`
- Create: `packages/downstream/shop-management-bundle/cordis.patch.yml`
- Create: `packages/downstream/shop-management-bundle/tests/profile-patch.spec.ts`
- Create: `packages/downstream/shop-management/README.md`
- Create: `packages/downstream/shop-management/README.zh.md`
- Create: `packages/downstream/shop-management-ui/README.md`
- Create: `packages/downstream/shop-management-ui/README.zh.md`
- Create: `packages/downstream/shop-management-bundle/README.md`
- Create: `packages/downstream/shop-management-bundle/README.zh.md`
- Modify: `packages/downstream/README.md`
- Modify: `packages/downstream/README.zh.md`
- Modify: `upstream-patches/manifest.json`
- Modify: `packages/util/official-bundles/src/bundles.ts`
- Modify: `packages/util/official-bundles/tests/official-bundles.spec.ts`
- Modify: `packages/boot/app-boot/src/profile.ts`
- Modify: `packages/boot/app-boot/tests/profile.spec.ts`
- Modify: `apps/cli/package.json`
- Modify: `apps/desktop/src/project-manager.ts`
- Modify: `apps/desktop/tests/project-manager.spec.ts`
- Test: `packages/downstream/shop-management-bundle/tests/profile-patch.spec.ts`

**Interfaces:**
- Consumes: Tasks 1-6 packages.
- Produces: installable `@deepseek-ai/dsh-shop-management-bundle`, included in new and upgraded shipped Web and Desktop profiles through audited upstream ownership.
- Config fields: `storePath`, `loginSkillName`, and `chromeExecutableCandidates?`; the bundle supplies deployment defaults through profile expressions.

- [ ] **Step 1: Write a failing bundle composition test**

```ts
it('mounts the shop Host package and Settings UI through one bundle', () => {
  expect(rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'shop-management', name: '@deepseek-ai/dsh-shop-management' }),
    expect.objectContaining({ id: 'shop-management-ui', name: '@deepseek-ai/dsh-shop-management-ui' }),
  ]))
  expect(packages).toContain('@deepseek-ai/dsh-shop-management')
})
```

- [ ] **Step 2: Run the bundle test and confirm it fails**

Run: `pnpm exec vitest run packages/downstream/shop-management-bundle/tests/profile-patch.spec.ts` — expected: FAIL because the bundle does not exist.

- [ ] **Step 3: Create the bundle and update profile composition through the patch manifest**

Register the Host package for Typert Remote generation, mount both rows, add the bundle to Web and Desktop templates and installation-owned upgrade tuples, and regenerate patches from the recorded upstream baseline. Do not edit a generated patch by hand. Update downstream package maps and bilingual READMEs with the exact install/configuration facts.

- [ ] **Step 4: Run focused repository verification**

Run: `pnpm run verify-downstream-boundary && pnpm run verify-upstream-patches && pnpm run verify-translation-pairing && pnpm run test:docs` — expected: PASS, except record any unrelated pre-existing failure separately with its exact command and file.

- [ ] **Step 5: Run build and rendered verification, then commit**

Run: `pnpm run build && pnpm run test:gui` — expected: PASS. Start the supported Web profile, open Settings, verify the complete page in light and dark themes at normal and narrow widths, and confirm leaving and re-entering the page performs another one-time status check without retaining the previous result.

```bash
git add packages/downstream packages/util/official-bundles upstream-patches
git commit -m "feat(shop): ship multi-shop configuration in web and desktop profiles"
```
