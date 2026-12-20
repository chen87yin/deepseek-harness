# 报表中心重设计开发计划

[English](2026-12-20-report-center-redesign.md) | 中文

> **供代理工作者使用：** 必须使用子技能：superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans，逐项执行本计划。使用复选框（`- [ ]`）跟踪步骤。

**目标：** 仅使用当前 API 返回的字段，将商户报表中心重建为稳定的列表-详情工作区，支持单店铺生成、运行记录详情和产物加入对话路径。

**架构：** 客户端展示和交互保留在 `merchant-report-ui`。仅 Host 执行的下载和本地文件落地保留在 `merchant-report`，并通过现有 Remote 命名空间暴露。不修改上游运行时；任何不可避免的上游修改都通过 `upstream-patches`。

**技术栈：** TypeScript、React、CSS Modules、Cordis、Typert Remote、Vitest、Testing Library。

**规格：** `docs/superpowers/specs/2026-12-20-report-center-redesign.zh.md`

## 全局约束

- 运行时改动位于 `packages/downstream`，并通过现有包注册。
- 不直接修改 `apps/`、`packages/client/` 或其他上游运行时路径。
- 使用共享 UI 基础组件、语义化 `--dsw-*` token 和类型化语言词典。
- 将 `shopIds` 保持为单元素数组；绝不发送零个或多个 ID。
- 不增加 API 未提供的日期快捷项或最近运行字段。
- 不为定时报表增加来源标记。
- 保持手动状态更新；不轮询。

## 审查重点

- 未启用的报表必须显示禁用的生成操作并解释原因。
- 状态不是 `ENABLED` 的店铺必须保持可见但不可选。
- 提交失败必须保留所选店铺、已输入参数和相同 `requestId`。
- 缺少 `finishedAt` 的任务必须显示缺少耗时的占位符，而不是错误日期。
- 390px 视口必须在不产生页面横向滚动的情况下保留所选报表的生成操作。

---

### Task 1：单店铺提交

**文件：**
- 修改：`packages/downstream/merchant-report-ui/src/client/GenerateReport.tsx`
- 修改：`packages/downstream/merchant-report-ui/src/client/ReportCenterPage.module.css`
- 修改：`packages/downstream/merchant-report-ui/src/client/locales.ts`
- 修改：`packages/downstream/merchant-report-ui/tests/generate-report.client.spec.tsx`

**接口：**
- 消费：`MerchantShop`、`MerchantReportSubmit`。
- 产出：以 `shopIds: [selectedShopId]` 提交。

- [ ] **步骤 1：更新店铺测试以断言只选中一个店铺**

将成功测试改为只点击一个店铺，断言 `onSubmit` 收到 `shopIds: ['shop-1']`，并增加一个测试验证选择第二个店铺会替换第一个。

- [ ] **步骤 2：运行定向测试并预期失败**

运行：`pnpm exec vitest run packages/downstream/merchant-report-ui/tests/generate-report.client.spec.tsx`

预期：FAIL，因为组件仍提交多选状态。

- [ ] **步骤 3：在 `GenerateReport.tsx` 中实现 `selectedShopId` 状态和单选店铺列表**

将 `shopIds` 数组状态替换为 `selectedShopId: string | undefined`。将每个已启用店铺渲染为带无障碍标签的原生单选项。提交 `shopIds: [selectedShopId]`。

- [ ] **步骤 4：为 `ReportCenterPage.module.css` 添加单选样式**

增加带键的 `shopOption`、`shopOptionSelected`、`shopOptionDisabled`、`shopRadio`、`shopName` 和 `shopStatus` 类。不要使用 `:has()`。

- [ ] **步骤 5：更新 `locales.ts` 中的 `form.selectShop` 并添加可用状态文案**

英文：`Select one shop`、`Available`、`Unavailable`。中文：`请选择一家店铺`、`可用`、`不可选`。

- [ ] **步骤 6：运行定向测试并预期通过**

运行：`pnpm exec vitest run packages/downstream/merchant-report-ui/tests/generate-report.client.spec.tsx`

预期：PASS。

- [ ] **步骤 7：提交**

```bash
git add packages/downstream/merchant-report-ui/src/client/GenerateReport.tsx packages/downstream/merchant-report-ui/src/client/ReportCenterPage.module.css packages/downstream/merchant-report-ui/src/client/locales.ts packages/downstream/merchant-report-ui/tests/generate-report.client.spec.tsx
git commit -m "feat(report-center): select one shop per report job"
```

### Task 2：稳定的目录列表与详情

**文件：**
- 修改：`packages/downstream/merchant-report-ui/src/client/ReportCenterPage.tsx`
- 修改：`packages/downstream/merchant-report-ui/src/client/ReportCenterPage.module.css`
- 修改：`packages/downstream/merchant-report-ui/src/client/ReportDetail.tsx`
- 修改：`packages/downstream/merchant-report-ui/src/client/locales.ts`
- 修改：`packages/downstream/merchant-report-ui/tests/report-center-page.client.spec.tsx`
- 修改：`packages/downstream/merchant-report-ui/tests/report-detail.client.spec.tsx`

**接口：**
- 消费：`ReportCatalogSnapshot` 和现有 `setReportSelected` 操作。
- 产出：稳定的双栏页面，打开详情时不改变列表列宽。

- [ ] **步骤 1：为稳定布局和启用状态文案编写测试**

断言报表行显示 `已启用` 或 `未启用`，详情开关读取为 `启用此报表`，并且 `selected` 为真前生成操作禁用。

- [ ] **步骤 2：运行定向测试并预期失败**

运行：`pnpm exec vitest run packages/downstream/merchant-report-ui/tests/report-center-page.client.spec.tsx packages/downstream/merchant-report-ui/tests/report-detail.client.spec.tsx`

预期：FAIL，因为新文案和已移除的最近运行断言。

- [ ] **步骤 3：在 `ReportCenterPage.tsx` 中将报表行替换为名称、说明和状态标签**

移除按报表变化的图标和最近运行摘要。添加在桌面端保留详情列的稳定网格。

- [ ] **步骤 4：在 `ReportDetail.tsx` 中将启用开关移到专用状态卡片**

保留开关语义。移除最近运行区域及其 props。显示 `启用此报表` 和生成前置提示。

- [ ] **步骤 5：运行定向测试并预期通过**

运行：`pnpm exec vitest run packages/downstream/merchant-report-ui/tests/report-center-page.client.spec.tsx packages/downstream/merchant-report-ui/tests/report-detail.client.spec.tsx`

预期：PASS。

- [ ] **步骤 6：提交**

```bash
git add packages/downstream/merchant-report-ui/src/client/ReportCenterPage.tsx packages/downstream/merchant-report-ui/src/client/ReportCenterPage.module.css packages/downstream/merchant-report-ui/src/client/ReportDetail.tsx packages/downstream/merchant-report-ui/src/client/locales.ts packages/downstream/merchant-report-ui/tests/report-center-page.client.spec.tsx packages/downstream/merchant-report-ui/tests/report-detail.client.spec.tsx
git commit -m "feat(report-center): stabilize catalog list and detail"
```

### Task 3：仅由 Schema 驱动的生成面板

**文件：**
- 修改：`packages/downstream/merchant-report-ui/src/client/GenerateReport.tsx`
- 修改：`packages/downstream/merchant-report-ui/src/client/ReportCenterPage.module.css`
- 修改：`packages/downstream/merchant-report-ui/tests/generate-report.client.spec.tsx`
- 修改：`packages/downstream/merchant-report-ui/tests/parameter-form.client.spec.ts`

**接口：**
- 消费：`MerchantReport.parameterSchema` 和店铺列表。
- 产出：与当前相同的参数字段，呈现在带提交摘要的 560px 右侧面板中。

- [ ] **步骤 1：编写拒绝日期快捷项并要求摘要的测试**

断言日期范围字段只渲染两个日期输入框，并且摘要包含所选报表名称和一个店铺。

- [ ] **步骤 2：运行定向测试并预期失败**

运行：`pnpm exec vitest run packages/downstream/merchant-report-ui/tests/generate-report.client.spec.tsx packages/downstream/merchant-report-ui/tests/parameter-form.client.spec.ts`

预期：FAIL，因为尚无摘要。

- [ ] **步骤 3：在 `GenerateReport.tsx` 及其 CSS 中添加生成面板布局和摘要**

使用现有 `aside.detail` 面板。按现有顺序渲染 Schema 字段。在页脚前添加摘要卡片。

- [ ] **步骤 4：运行定向测试并预期通过**

运行：`pnpm exec vitest run packages/downstream/merchant-report-ui/tests/generate-report.client.spec.tsx packages/downstream/merchant-report-ui/tests/parameter-form.client.spec.ts`

预期：PASS。

- [ ] **步骤 5：提交**

```bash
git add packages/downstream/merchant-report-ui/src/client/GenerateReport.tsx packages/downstream/merchant-report-ui/src/client/ReportCenterPage.module.css packages/downstream/merchant-report-ui/tests/generate-report.client.spec.tsx packages/downstream/merchant-report-ui/tests/parameter-form.client.spec.ts
git commit -m "feat(report-center): present schema-only generation sheet"
```

### Task 4：运行记录表格与详情

**文件：**
- 修改：`packages/downstream/merchant-report-ui/src/client/JobList.tsx`
- 修改：`packages/downstream/merchant-report-ui/src/client/JobDetail.tsx`
- 修改：`packages/downstream/merchant-report-ui/src/client/job-list.ts`
- 修改：`packages/downstream/merchant-report-ui/src/client/ReportCenterPage.module.css`
- 修改：`packages/downstream/merchant-report-ui/src/client/locales.ts`
- 修改：`packages/downstream/merchant-report-ui/tests/job-list.client.spec.tsx`
- 修改：`packages/downstream/merchant-report-ui/tests/job-detail.client.spec.tsx`

**接口：**
- 消费：`MerchantReportJob`、`MerchantReportJobDetail` 和店铺目录。
- 产出：含报表名称、提交时间、耗时和状态的表格；含店铺、参数和产物的详情面板。

- [ ] **步骤 1：添加耗时和缺少完成时间的测试**

由 `createdAt` 和 `finishedAt` 计算耗时。断言缺少 `finishedAt` 时渲染 `—`。

- [ ] **步骤 2：运行定向测试并预期失败**

运行：`pnpm exec vitest run packages/downstream/merchant-report-ui/tests/job-list.client.spec.tsx packages/downstream/merchant-report-ui/tests/job-detail.client.spec.tsx`

预期：FAIL，因为耗时文案。

- [ ] **步骤 3：将任务列表转换为带键表格并更新详情元数据**

保留状态筛选和手动刷新。表格只展示列表字段，`getJob` 返回后再展示详情字段。

- [ ] **步骤 4：运行定向测试并预期通过**

运行：`pnpm exec vitest run packages/downstream/merchant-report-ui/tests/job-list.client.spec.tsx packages/downstream/merchant-report-ui/tests/job-detail.client.spec.tsx`

预期：PASS。

- [ ] **步骤 5：提交**

```bash
git add packages/downstream/merchant-report-ui/src/client/JobList.tsx packages/downstream/merchant-report-ui/src/client/JobDetail.tsx packages/downstream/merchant-report-ui/src/client/job-list.ts packages/downstream/merchant-report-ui/src/client/ReportCenterPage.module.css packages/downstream/merchant-report-ui/src/client/locales.ts packages/downstream/merchant-report-ui/tests/job-list.client.spec.tsx packages/downstream/merchant-report-ui/tests/job-detail.client.spec.tsx
git commit -m "feat(report-center): present run history as table and detail"
```

### Task 5：创建报表入口

**文件：**
- 修改：`packages/downstream/merchant-report-ui/src/client/ReportCenterPage.tsx`
- 修改：`packages/downstream/merchant-report-ui/src/client/index.ts`
- 修改：`packages/downstream/merchant-report-ui/src/client/locales.ts`
- 修改：`packages/downstream/merchant-report-ui/tests/report-center-page.client.spec.tsx`
- 修改：`packages/downstream/merchant-report-ui/tests/apply.client.spec.ts`

**接口：**
- 消费：两个新的注入操作 `onCreateByChat` 和 `onCreateBySchedule`。
- 产出：包含两个带标签入口的分段页头操作。

- [ ] **步骤 1：为两个页头入口及其标签编写测试**

断言渲染 `通过对话创建` 和 `定时生成`，并调用各自回调。

- [ ] **步骤 2：运行定向测试并预期失败**

运行：`pnpm exec vitest run packages/downstream/merchant-report-ui/tests/report-center-page.client.spec.tsx packages/downstream/merchant-report-ui/tests/apply.client.spec.ts`

预期：FAIL，因为这些操作不存在。

- [ ] **步骤 3：添加注入操作和分段页头菜单**

确定打开新 Session 的 Shell 操作和打开自动化任务页面的操作。通过 `injected()` 接线。不要创建报表配置表单。

- [ ] **步骤 4：运行定向测试并预期通过**

运行：`pnpm exec vitest run packages/downstream/merchant-report-ui/tests/report-center-page.client.spec.tsx packages/downstream/merchant-report-ui/tests/apply.client.spec.ts`

预期：PASS。

- [ ] **步骤 5：提交**

```bash
git add packages/downstream/merchant-report-ui/src/client/ReportCenterPage.tsx packages/downstream/merchant-report-ui/src/client/index.ts packages/downstream/merchant-report-ui/src/client/locales.ts packages/downstream/merchant-report-ui/tests/report-center-page.client.spec.tsx packages/downstream/merchant-report-ui/tests/apply.client.spec.ts
git commit -m "feat(report-center): add create-report entry points"
```

### Task 6：落地产物并加入对话

**文件：**
- 修改：`packages/downstream/merchant-report/src/types.ts`
- 修改：`packages/downstream/merchant-report/src/client.ts`
- 修改：`packages/downstream/merchant-report/src/index.ts`
- 修改：`packages/downstream/merchant-report/tests/service.spec.ts`
- 修改：`packages/downstream/merchant-report-ui/src/client/JobDetail.tsx`
- 修改：`packages/downstream/merchant-report-ui/src/client/index.ts`
- 修改：`packages/downstream/merchant-report-ui/src/client/locales.ts`
- 修改：`packages/downstream/merchant-report-ui/tests/job-detail.client.spec.tsx`

**接口：**
- 消费：`MerchantReportArtifact`、`ctx.fs`、当前 Session 目录和现有文件引用插入路径。
- 产出：`ctx.remote.merchantReport` 上的 `materializeArtifact({ sessionId, jobId, artifactType, fileName }): Promise<MerchantReportResult<{ path: string }>>`。

- [ ] **步骤 1：定位准确的 Session 与文件引用接线**

阅读工作目录服务、Remote 调用模型和 `ui-reference`，确认 Host 方法如何命名调用方 Session，以及 Client 如何将 `@path` 引用插入草稿。编码前记录准确调用签名。

- [ ] **步骤 2：为下载、路径限制和字节写入编写 Host 测试**

断言该方法获取 `downloadUrl`，解析 Session 目录内的目标位置，通过 `ctx.fs.writeBytes` 写入字节，并返回路径。断言不安全或非 HTTP URL 失败且不写文件。

- [ ] **步骤 3：运行 Host 测试并预期失败**

运行：`pnpm exec vitest run packages/downstream/merchant-report/tests/service.spec.ts`

预期：FAIL，因为该方法不存在。

- [ ] **步骤 4：在 Host 服务中实现 `materializeArtifact`**

将该方法加入类型化 Remote 命名空间。Token 处理保留在 `MerchantReportApi`。使用 `ctx.fs.writeBytes` 并返回显示路径。

- [ ] **步骤 5：运行 Host 测试并预期通过**

运行：`pnpm exec vitest run packages/downstream/merchant-report/tests/service.spec.ts`

预期：PASS。

- [ ] **步骤 6：为加入对话操作添加 Client 测试**

断言每个产物显示 `添加到对话`，并断言选择一个操作时以产物路径调用新的注入操作。

- [ ] **步骤 7：运行 Client 测试并预期失败**

运行：`pnpm exec vitest run packages/downstream/merchant-report-ui/tests/job-detail.client.spec.tsx`

预期：FAIL，因为该操作不存在。

- [ ] **步骤 8：在 `JobDetail.tsx` 和 `index.ts` 中实现产物操作和引用插入**

先落地产物，再调用现有引用插入路径。不要把产物字节复制到提示词中。

- [ ] **步骤 9：运行 Client 测试并预期通过**

运行：`pnpm exec vitest run packages/downstream/merchant-report-ui/tests/job-detail.client.spec.tsx`

预期：PASS。

- [ ] **步骤 10：提交**

```bash
git add packages/downstream/merchant-report packages/downstream/merchant-report-ui
git commit -m "feat(report-center): add generated artifacts to conversations"
```

### Task 7：验证

**文件：**
- 只修改验证失败所要求的文件。

- [ ] **步骤 1：运行下游包测试**

运行：`pnpm exec vitest run packages/downstream/merchant-report packages/downstream/merchant-report-ui`

预期：PASS。

- [ ] **步骤 2：对涉及包运行类型检查和构建检查**

运行：`pnpm exec tsc -b packages/downstream/merchant-report/tsconfig.json packages/downstream/merchant-report-ui/tsconfig.json`

预期：PASS。

- [ ] **步骤 3：运行 `pnpm run test:docs`**

预期：PASS。

- [ ] **步骤 4：运行 `git diff --check`**

预期：无输出。

- [ ] **步骤 5：审查差异是否符合下游边界**

确认 `packages/downstream` 之外没有运行时改动。
