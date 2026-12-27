# 多店配置实施计划

[English](2026-12-27-multi-shop-configuration.md) | 中文

> **供智能体执行者使用：** 必须使用 `superpowers:subagent-driven-development`（推荐）或 `superpowers:executing-plans` 按任务逐项实施本计划。步骤使用复选框（`- [ ]`）跟踪。

**目标：** 在设置中增加店铺登录配置和平台密码保存、一次性登录与 Chrome 检测，并向触发后的采集任务提供店铺标识；任务先调用独立登录 Skill，再执行现有 `dsh-chrome` 查询。

**架构：** 下游 Host 包拥有本机店铺文档、凭据记录、Chrome 检测和范围很窄的登录/状态集成协议。下游 Client 包渲染一个 `settings.section`，并只把检测到的登录状态保留在页面内存中。bundle 把两个包挂载到随附 Web 与 Desktop profile；Schedule 持久化和所有登录/浏览器行为继续归现有系统所有。

**技术栈：** TypeScript、Cordis 插件与服务、生成的 Typert Remote 方法、React、CSS Modules、`ctx.credentials`、现有 Schedule 服务、原子 JSON 存储、Vitest 和 Client 测试运行时。

**设计文档：** `docs/superpowers/specs/2026-12-27-multi-shop-configuration-design.md`

## 全局约束

- 运行时代码改动留在 `packages/downstream`；该目录之外的 profile 改动必须在 `upstream-patches/manifest.json` 中登记归属并重新生成补丁。
- 不导入、调用或依赖 `ecom-agent-bridge` 或商户报表包。
- 不实现浏览器登录、验证码处理、设备确认、浏览器控制或平台查询。
- 不持久化登录状态、Cookie、Token、会话、账号摘要、浏览器目标或查询结果。
- 通过 `ctx.credentials` 在 `shop-management` 作用域下保存每个平台登录密码；永不向 Client 返回已保存密码。
- 保存或编辑店铺从不启动登录。
- 手动或定时采集触发时先调用独立登录 Skill；只有该 Skill 报告成功后才执行现有 `dsh-chrome` 查询。
- 使用现有 Schedule 服务；不增加调度器或结果数据库。
- 进入设置页时对每家可见店铺执行一次登录状态检查；不轮询、不持久化结果。
- 只检测 Google Chrome 是否安装及其版本；不读取 Profile、Cookie、历史记录、扩展或已打开标签页。
- 遵循仓库的 TypeScript、Cordis、Client 组件、本地化、样式、文档和下游规则。

## 审查重点

1. 为新增、替换、保存失败或未修改密码的更新提交的密码，不得出现在店铺响应、提示词、错误、日志、Session 或持久化的非秘密文档中。
2. 登录状态检测失败或不可用时必须显示“无法检测”，不得触发登录，也不能显示为已登录。
3. 采集任务提示词必须只包含店铺 ID 和采集类别 ID，不能包含密码，并且必须要求先调用独立登录 Skill，再执行现有 `dsh-chrome` 查询。
4. 新增、替换密码或删除只成功一部分时必须保留可重试状态，不能把半配置店铺显示为可用。
5. Chrome 检测不能把无法读取的可执行文件、格式错误的版本输出或其他 Chromium 浏览器误认为 Google Chrome。

---

### 任务 1：Host 领域类型、目录和持久化店铺存储

**文件：**
- 新建：`packages/downstream/shop-management/package.json`
- 新建：`packages/downstream/shop-management/tsconfig.json`
- 新建：`packages/downstream/shop-management/tsconfig.host.json`
- 新建：`packages/downstream/shop-management/tsconfig.client.json`
- 新建：`packages/downstream/shop-management/tsdown.config.ts`
- 新建：`packages/downstream/shop-management/src/types.ts`
- 新建：`packages/downstream/shop-management/src/catalog.ts`
- 新建：`packages/downstream/shop-management/src/store.ts`
- 新建：`packages/downstream/shop-management/src/index.ts`
- 测试：`packages/downstream/shop-management/tests/store.spec.ts`

**接口：**
- 产出：`ShopId`、`ShopPlatformId`、`CollectionCategoryId`、`ShopRecord`、`ShopDocument`、`CollectionScheduleRecord`。
- 产出：`createShopStore(file: string): ShopStore`，包含 `load(): Promise<ShopDocument>` 和 `save(document: ShopDocument): Promise<void>`。
- 产出的稳定目录 ID：`taobao-tmall`、`douyin`、`jd`、`pinduoduo`；`merchant`；以及设计文档中的五个采集类别 ID。

- [ ] **步骤 1：增加会失败的存储测试**

```ts
it('round-trips non-secret shop records and rejects an unknown document version', async () => {
  const store = createShopStore(join(root, 'shops.json'))
  await store.save(sampleDocument)
  expect(await store.load()).toEqual(sampleDocument)
  await writeFile(join(root, 'shops.json'), '{"version":99,"shops":[],"schedule":null}')
  await expect(store.load()).rejects.toThrow('shop-management: unsupported document version')
})
```

- [ ] **步骤 2：运行存储测试并确认失败**

运行：`pnpm exec vitest run packages/downstream/shop-management/tests/store.spec.ts`——预期：失败，因为包和 `createShopStore` 尚不存在。

- [ ] **步骤 3：实现包骨架、类型、稳定目录和原子存储**

使用 `atomicWrite` 替换文件，读取时校验完整持久化文档，并使用规范 ISO 字符串表示时间戳。所有供 `ShopRecord` 和 `ShopDocument` 使用的类型都不能包含 `password`。

- [ ] **步骤 4：运行存储测试**

运行：`pnpm exec vitest run packages/downstream/shop-management/tests/store.spec.ts`——预期：通过。

- [ ] **步骤 5：提交领域切片**

```bash
git add packages/downstream/shop-management
git commit -m "feat(shop): add durable shop configuration store"
```

### 任务 2：密码存储、Host 服务和安全 Remote 方法

**文件：**
- 新建：`packages/downstream/shop-management/src/credentials.ts`
- 新建：`packages/downstream/shop-management/src/service.ts`
- 修改：`packages/downstream/shop-management/src/index.ts`
- 测试：`packages/downstream/shop-management/tests/service.spec.ts`
- 测试：`packages/downstream/shop-management/tests/remote.client.spec.ts`

**接口：**
- 消费：任务 1 的 `ShopStore`、目录和记录类型。
- 产出：`ctx.shopManagement` 上的 `ShopManagementService`。
- 产出 Remote 方法 `getState()`、`saveShop(request)` 和 `deleteShop(id)`。
- 产出只在 Host 中使用的 `resolveLoginAccount(shopId): Promise<ResolvedLoginAccount | undefined>`，返回 `{ platformId, accountTypeId, loginAccount, password }`；该方法不加 `@Remote`，只供独立登录 Skill 的 Host 侧实现使用。
- 密码记录使用 `credentialKey('shop-management', shopId)`，grant payload 为 `{ version: 1, password }`。

- [ ] **步骤 1：编写会失败的服务测试**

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

- [ ] **步骤 2：运行测试并确认失败**

运行：`pnpm exec vitest run packages/downstream/shop-management/tests/service.spec.ts`——预期：失败，因为密码协调和 Remote 方法尚不存在。

- [ ] **步骤 3：实现凭据协调和服务**

新增时先写密码，再写店铺记录；失败时保留店铺 ID，使重试覆盖同一凭据记录。删除时先停止暴露店铺，再删除凭据，最后删除记录。所有 Client 返回值不得包含 `password`，Host 错误不得包含凭据值。

- [ ] **步骤 4：验证服务和生成的 Remote 接口**

运行：`pnpm exec vitest run packages/downstream/shop-management/tests/service.spec.ts packages/downstream/shop-management/tests/remote.client.spec.ts`——预期：通过。

- [ ] **步骤 5：提交 Host 服务**

```bash
git add packages/downstream/shop-management
git commit -m "feat(shop): store shop passwords and expose shop management"
```

### 任务 3：登录 Skill 边界与 Schedule 集成

**文件：**
- 新建：`packages/downstream/shop-management/src/login-integration.ts`
- 新建：`packages/downstream/shop-management/src/schedule.ts`
- 修改：`packages/downstream/shop-management/src/service.ts`
- 测试：`packages/downstream/shop-management/tests/schedule.spec.ts`
- 测试：`packages/downstream/shop-management/tests/login-integration.spec.ts`

**接口：**
- 消费：任务 1-2 的记录、`resolveLoginAccount` 和现有 `ctx.schedule` 服务。
- 产出可选的 Host 服务 `ctx.shopLoginInspector.inspect({ shopId, platformId, accountTypeId, loginAccount })`，返回 `logged-in`、`login-required` 或 `unavailable`。
- 产出 `buildCollectionPrompt({ loginSkillName, shops })`，其中只包含店铺 ID、稳定平台/类别 ID 和已配置登录 Skill 名称。
- 产出 Remote 方法 `inspectLoginStatuses()`、`resolveCollectionPrompt(shopIds)` 和 `saveCollectionSchedule(request)`。

- [ ] **步骤 1：编写会失败的边界测试**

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

- [ ] **步骤 2：运行测试并确认失败**

运行：`pnpm exec vitest run packages/downstream/shop-management/tests/schedule.spec.ts packages/downstream/shop-management/tests/login-integration.spec.ts`——预期：失败，因为提示词构造、状态检查和计划协调尚不存在。

- [ ] **步骤 3：实现两个 Host 专用集成**

使用 `new` 目标创建或更新一个现有 Schedule 任务。仅在计划已经存在时因店铺保存而更新任务；该流程从不调用登录 Skill。`inspectLoginStatuses()` 只调用可选检测器，缺少提供方或检测失败时返回 `unavailable`。不要把检测结果写入店铺文档。

- [ ] **步骤 4：运行边界测试**

运行：`pnpm exec vitest run packages/downstream/shop-management/tests/schedule.spec.ts packages/downstream/shop-management/tests/login-integration.spec.ts`——预期：通过。

- [ ] **步骤 5：提交边界实现**

```bash
git add packages/downstream/shop-management
git commit -m "feat(shop): connect tasks and login status without owning login"
```

### 任务 4：Google Chrome 检测

**文件：**
- 新建：`packages/downstream/shop-management/src/chrome.ts`
- 修改：`packages/downstream/shop-management/src/service.ts`
- 测试：`packages/downstream/shop-management/tests/chrome.spec.ts`

**接口：**
- 产出：`detectGoogleChrome(internals): Promise<{ installed: false } | { installed: true; version: string }>`。
- 产出 Remote 方法 `getChrome()`。
- `internals` 允许注入候选路径、可执行文件状态检查和版本命令执行，使平台测试不会启动 Chrome。

- [ ] **步骤 1：编写会失败的跨平台检测测试**

```ts
it.each(['win32', 'darwin', 'linux'] as const)('reports Google Chrome and its version on %s', async (platform) => {
  const result = await detectGoogleChrome(fakeChrome({ platform, version: '139.0.7258.67' }))
  expect(result).toEqual({ installed: true, version: '139.0.7258.67' })
})

it('does not treat Chromium or malformed version output as Google Chrome', async () => {
  await expect(detectGoogleChrome(fakeChrome({ executable: 'chromium', output: 'Chromium 138' }))).resolves.toEqual({ installed: false })
})
```

- [ ] **步骤 2：运行检测测试并确认失败**

运行：`pnpm exec vitest run packages/downstream/shop-management/tests/chrome.spec.ts`——预期：失败，因为检测尚不存在。

- [ ] **步骤 3：实现只在 Host 中使用的可执行文件与版本检测**

对每个受支持操作系统，只搜索有记录的 Google Chrome 安装位置或 PATH 名称，使用 `--version` 调用候选程序，并只接受严格的 Google Chrome 版本结果；不得检查 Chrome Profile 或已打开浏览器状态。

- [ ] **步骤 4：运行检测测试**

运行：`pnpm exec vitest run packages/downstream/shop-management/tests/chrome.spec.ts`——预期：通过。

- [ ] **步骤 5：提交 Chrome 检测**

```bash
git add packages/downstream/shop-management
git commit -m "feat(shop): detect installed Google Chrome"
```

### 任务 5：设置包和临时的页面模型

**文件：**
- 新建：`packages/downstream/shop-management-ui/package.json`
- 新建：`packages/downstream/shop-management-ui/tsconfig.json`
- 新建：`packages/downstream/shop-management-ui/tsdown.config.ts`
- 新建：`packages/downstream/shop-management-ui/src/index.ts`
- 新建：`packages/downstream/shop-management-ui/src/client/index.ts`
- 新建：`packages/downstream/shop-management-ui/src/client/model.ts`
- 新建：`packages/downstream/shop-management-ui/src/client/locales.ts`
- 测试：`packages/downstream/shop-management-ui/tests/model.client.spec.ts`
- 测试：`packages/downstream/shop-management-ui/tests/apply.client.spec.ts`

**接口：**
- 消费：任务 2-4 的 Remote 方法。
- 产出：一个 ID 为 `multi-shop` 的 `settings.section` 注册。
- 产出页面快照 `{ shops, schedule, loginStatuses, chrome, status, error }`；`loginStatuses` 不持久化，并在每次进入页面时重置。

- [ ] **步骤 1：编写会失败的模型和注册测试**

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

- [ ] **步骤 2：运行 UI 模型测试并确认失败**

运行：`pnpm exec vitest run packages/downstream/shop-management-ui/tests/model.client.spec.ts packages/downstream/shop-management-ui/tests/apply.client.spec.ts`——预期：失败，因为 UI 包尚不存在。

- [ ] **步骤 3：实现包、页面模型、本地化归属和设置注册**

不在定时器、设置事件或无关保存后刷新登录状态。分区卸载时丢弃状态。保存错误和当前店铺数据保持可见。

- [ ] **步骤 4：运行 UI 模型测试**

运行：`pnpm exec vitest run packages/downstream/shop-management-ui/tests/model.client.spec.ts packages/downstream/shop-management-ui/tests/apply.client.spec.ts`——预期：通过。

- [ ] **步骤 5：提交 UI 模型**

```bash
git add packages/downstream/shop-management-ui
git commit -m "feat(shop-ui): add settings model and registration"
```

### 任务 6：设置页、店铺编辑器、计划对话框和 Chrome 卡片

**文件：**
- 新建：`packages/downstream/shop-management-ui/src/client/ShopManagementPage.tsx`
- 新建：`packages/downstream/shop-management-ui/src/client/ShopEditor.tsx`
- 新建：`packages/downstream/shop-management-ui/src/client/CollectionScheduleDialog.tsx`
- 新建：`packages/downstream/shop-management-ui/src/client/ChromeCard.tsx`
- 新建：`packages/downstream/shop-management-ui/src/client/ShopManagementPage.module.css`
- 修改：`packages/downstream/shop-management-ui/src/client/index.ts`
- 测试：`packages/downstream/shop-management-ui/tests/shop-management-page.client.spec.tsx`
- 测试：`packages/downstream/shop-management-ui/tests/shop-editor.client.spec.tsx`
- 测试：`packages/downstream/shop-management-ui/tests/chrome-card.client.spec.tsx`

**接口：**
- 消费：任务 5 的快照和动作。
- 产出给定设计中的列表、空态、筛选、搜索、临时登录状态列、新增/编辑流程、立即采集操作、共享计划对话框、未保存状态页脚、Google Chrome 卡片和显式重新扫描操作。

- [ ] **步骤 1：编写会失败的用户行为测试**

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

- [ ] **步骤 2：运行组件测试并确认失败**

运行：`pnpm exec vitest run packages/downstream/shop-management-ui/tests/shop-management-page.client.spec.tsx packages/downstream/shop-management-ui/tests/shop-editor.client.spec.tsx packages/downstream/shop-management-ui/tests/chrome-card.client.spec.tsx`——预期：失败，因为页面和控件尚不存在。

- [ ] **步骤 3：使用共享基础组件和主题 Token 实现界面**

密码字段只保存在组件本地，只在新增或替换时必填，编辑时不回填，并在请求结束后清除。状态列包含加载中、已登录、需要登录和无法检测；卸载后不保留值。立即采集请求 Host 构造的提示词并启动新对话，不直接调用登录或平台查询。Chrome 卡片只列出 Google Chrome，并通过一次性模型的显式重新扫描动作刷新。

- [ ] **步骤 4：运行聚焦 GUI 测试并检查组装后的设置页**

运行：`pnpm run test:gui`——预期：通过。在浅色和深色主题及正常、窄宽度下打开组装后的 Web 设置页，检查空态、有数据、表单、禁用、保存失败、状态不可用、Chrome 未安装和已安装状态。

- [ ] **步骤 5：提交用户界面**

```bash
git add packages/downstream/shop-management-ui
git commit -m "feat(shop-ui): add multi-shop configuration settings"
```

### 任务 7：Bundle、profile 组合、文档和最终验证

**文件：**
- 新建：`packages/downstream/shop-management-bundle/package.json`
- 新建：`packages/downstream/shop-management-bundle/tsconfig.json`
- 新建：`packages/downstream/shop-management-bundle/src/index.ts`
- 新建：`packages/downstream/shop-management-bundle/cordis.patch.yml`
- 新建：`packages/downstream/shop-management-bundle/tests/profile-patch.spec.ts`
- 新建：`packages/downstream/shop-management/README.md`
- 新建：`packages/downstream/shop-management/README.zh.md`
- 新建：`packages/downstream/shop-management-ui/README.md`
- 新建：`packages/downstream/shop-management-ui/README.zh.md`
- 新建：`packages/downstream/shop-management-bundle/README.md`
- 新建：`packages/downstream/shop-management-bundle/README.zh.md`
- 修改：`packages/downstream/README.md`
- 修改：`packages/downstream/README.zh.md`
- 修改：`upstream-patches/manifest.json`
- 修改：`packages/util/official-bundles/src/bundles.ts`
- 修改：`packages/util/official-bundles/tests/official-bundles.spec.ts`
- 修改：`packages/boot/app-boot/src/profile.ts`
- 修改：`packages/boot/app-boot/tests/profile.spec.ts`
- 修改：`apps/cli/package.json`
- 修改：`apps/desktop/src/project-manager.ts`
- 修改：`apps/desktop/tests/project-manager.spec.ts`
- 测试：`packages/downstream/shop-management-bundle/tests/profile-patch.spec.ts`

**接口：**
- 消费：任务 1-6 的包。
- 产出可安装的 `@deepseek-ai/dsh-shop-management-bundle`，并通过有审计归属的上游补丁加入新建和升级后的随附 Web 与 Desktop profile。
- 配置字段：`storePath`、`loginSkillName` 和可选 `chromeExecutableCandidates`；bundle 通过 profile 表达式提供部署默认值。

- [ ] **步骤 1：编写会失败的 bundle 组合测试**

```ts
it('mounts the shop Host package and Settings UI through one bundle', () => {
  expect(rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'shop-management', name: '@deepseek-ai/dsh-shop-management' }),
    expect.objectContaining({ id: 'shop-management-ui', name: '@deepseek-ai/dsh-shop-management-ui' }),
  ]))
  expect(packages).toContain('@deepseek-ai/dsh-shop-management')
})
```

- [ ] **步骤 2：运行 bundle 测试并确认失败**

运行：`pnpm exec vitest run packages/downstream/shop-management-bundle/tests/profile-patch.spec.ts`——预期：失败，因为 bundle 尚不存在。

- [ ] **步骤 3：创建 bundle，并通过补丁清单更新 profile 组合**

将 Host 包注册到 Typert Remote 生成流程，挂载两个配置行，把 bundle 加入 Web 和 Desktop 模板及安装拥有的升级元组，再从已记录的上游基线重新生成补丁。不要手改生成的补丁。更新下游包映射与双语 README，写明准确的安装和配置事实。

- [ ] **步骤 4：运行聚焦仓库验证**

运行：`pnpm run verify-downstream-boundary && pnpm run verify-upstream-patches && pnpm run verify-translation-pairing && pnpm run test:docs`——预期：通过；若存在无关的既有失败，单独记录其准确命令和文件。

- [ ] **步骤 5：运行构建和渲染验证，然后提交**

运行：`pnpm run build && pnpm run test:gui`——预期：通过。启动受支持的 Web profile，打开设置，在浅色和深色主题及正常、窄宽度下检查完整页面，并确认离开后再次进入会重新执行一次状态检测，不会保留旧结果。

```bash
git add packages/downstream packages/util/official-bundles upstream-patches
git commit -m "feat(shop): ship multi-shop configuration in web and desktop profiles"
```
