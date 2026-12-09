# Agent Note: 以 downstream Host 与 Client 插件提供商户报表

Status: implemented

[English](2026-12-09-merchant-report-downstream-plugins.md) | 中文

## 问题

商户需要发现当前租户已选择的报表样例、为一个或多个店铺生成报表，并获取生成的 HTML、Markdown 和 JSON 产物。报表 API 要求企业 OIDC Access Token，并接受可能在不发布客户端的情况下扩展的报表 Schema。该功能必须能从官方 Harness 组合中移除，且不能把租户凭据或执行 HTML 的界面放进浏览器。

## 决策

### 分离 Host、Client 与 bundle 包

[`@deepseek-ai/dsh-merchant-report`](../../../../packages/downstream/merchant-report/README.zh.md) 拥有企业认证 HTTP 集成，并贡献生成的 `ctx.remote.merchantReport` Client Remote 声明。[`@deepseek-ai/dsh-merchant-report-ui`](../../../../packages/downstream/merchant-report-ui/README.zh.md) 通过 slots 贡献侧栏入口和主页面。[`@deepseek-ai/dsh-merchant-report-bundle`](../../../../packages/downstream/merchant-report-bundle/README.zh.md) 挂载这两行，并将 Host 包加入 `typert-loader.packages`。UI 只类型导入 Remote 声明，无法接触企业 Token。

三个运行时包都位于 `packages/downstream`；上游 `apps/web` 树只通过受审计的 `14-merchant-report-acceptance` 补丁拥有浏览器验收 fixture 和测试。

Host 为 API origin 解析 Token、发送请求，并在 HTTP 401 后刷新 Token 重试一次。每个成功响应都通过有上限的 JSON 读取器解码并由 Zod 校验；超过 2 MiB 的响应会作为协议失败拒绝，而不是被当成空结果接受。后端错误码和信息保持为类型化结果，Client 不根据本地化消息文字分支。

### 服务端拥有共享选择与校验

报表选择由租户共享，普通用户可以通过幂等选择接口修改。修改成功后，Client 重新加载报表目录，而不是只修补本地副本。报表表单映射常用标量、日期、日期范围、布尔、单选和未知 JSON 节点；服务端仍是 Schema 校验的权威。提交失败会保留表单值和相同 `requestId`，修改字段或店铺则开始新的请求身份。

### 查询跟随页面进入与主动刷新

报表页不轮询。挂载 Client 插件只注册页面，不查询 API。进入所选主页面时加载目录、店铺和第一页运行记录；离开后再次进入会重新加载。刷新操作查询当前视图。这样安装插件但用户未打开页面时，profile 不会访问报表 API。

### 产物离开应用边界

成功运行详情显示返回的三个产物链接。Client 只允许绝对 HTTP(S) URL，并在外部打开；不会在应用内渲染报表 HTML。Host 不代理产物正文。

### Bundle 重述所需的全部 Typert 贡献者

Profile patch 会替换一行的完整 `config`。因此商户报表 Bundle 重述当前 `typert-loader` 列表：`@deepseek-ai/dsh-file-reference`、`@deepseek-ai/dsh-enterprise-account` 和 `@deepseek-ai/dsh-merchant-report`，并将这些包声明为 Bundle 依赖。上游组合增加其他 Typert 贡献者时，Bundle 必须同步加入该列表，不能假设数组会跨补丁层合并。

## 考虑过的替代方案

**直接向上游 Client 与 Web Bundle 增加该功能。** 这会让部署特定的企业 API 进入所有官方组合，并失去独立卸载能力。

**让浏览器直接调用商户 API 并持有 Access Token。** Token 会越过仅限 Host 的凭据边界，浏览器代码还需负责 Token 刷新与外部响应校验。

**在 iframe 中渲染现有独立 HTML 原型。** 这会重复 DSH 的布局、本地化、主题和无障碍行为，并在应用内执行报表 HTML。

**为所有报表 Schema 只生成一个 JSON 编辑器。** 当前和预期 Schema 中有日期、数字、布尔和选择控件更清晰、更安全的字段。不支持的节点仍保留 JSON 回退。

**轮询每个排队报表直到完成。** API 约定只要求页面进入或主动刷新；轮询会增加后台流量，并要求另一套生命周期与取消策略。

## 后果

- Host 与 UI 可以通过 Bundle 独立更新或移除，报表凭据和外部响应校验保留在 Host。
- 2 MiB 响应上限是协议安全限制。确实需要更大报表元数据的部署必须修改该决策和对应测试。
- Schema 支持有意保持有限。新的顶层标量符合已有字段种类时可以映射，其他节点仍可通过 JSON 使用。
- Profile patch 不会合并数组，因此 Typert 列表是跨上游版本维护点。
- 运行记录不在后台更新。用户进入页面或刷新运行视图后才能看到新状态。
- 报表 HTML、Markdown 和 JSON 产物在应用外下载或打开，不属于 Session 内容。

## 测试

单元测试覆盖 Schema 映射、未知 JSON 参数、表单保留与 request ID、状态筛选、本地化标签、详情加载失败、选择后刷新、单次 401 刷新、超大响应、排序和 profile 组合。真实 Host/Client/账号组合的浏览器场景覆盖报表选择、生成、运行详情、下载操作、浅色与深色主题，以及 390px 视口无页面级横向滚动。
