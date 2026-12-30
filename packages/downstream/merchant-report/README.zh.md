---
description: "使用当前企业租户调用商户报表 API，并向 Client 暴露类型化报表、店铺、任务和产物结果。"
kind: "package-reference"
---

# @deepseek-ai/dsh-merchant-report

[English](README.md) | 中文

## 概述

使用本包加载商户报表、管理租户选择、运行或定时生成报表、检查产物，并将产物落地以供对话引用。Host 注册 `report_catalog`、`report_jobs`、`report_job`、`report_schedule`、`report_prepare` 和 `report_generate`，让对话选择一个已启用报表和店铺、校验参数、查询运行状态与产物、创建循环任务、确认立即请求并幂等提交。企业 Token 只保留在 Host，结果均经过类型化校验。循环存储归 Schedule 服务所有，RPA 执行不属于本包。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

将本包与 enterprise account 服务一同挂载。Host 侧注册 `ctx.merchantReport`，Client 侧挂载生成的 `ctx.remote.merchantReport` 命名空间。

| 字段 | 默认值 | 含义 |
|---|---|---|
| `apiBaseUrl` | required | 商户报表 API 绝对基址，通常以 `/api/v1` 结尾 |
| `requestTimeoutMs` | `30000` | 单次请求超时，单位毫秒 |
| `artifactOrigins` | 报表 API origin | 允许下载产物的额外 HTTP(S) origin；每一次重定向都必须保持一致地留在此集合内 |
| `maxArtifactBytes` | `52428800` | Host 接受的产物响应正文最大字节数 |
| `preparedRequestTtlMs` | `600000` | 模型准备的报表请求在必须重新准备前的有效期 |
| `maxPreparedRequests` | `200` | Host 保留的未过期模型准备请求上限 |

API origin 必须与企业账号 issuer origin 一致，Host 才能解析并刷新 Bearer Token。

目录和生成功能需要 `enterpriseAccount` 与 `tools`。交互式模型提交还使用可选的 `approval` 服务；缺少它时，`report_generate` 会报告无法确认。对话创建定时任务还使用可选的 `schedule` 服务；缺少它时，`report_schedule` 会报告定时功能不可用。由定时消息触发的调用沿用该定时任务的用户授权，不再要求第二次确认。将产物加入对话还额外需要 `sessions`、`workingDirectory` 和 `fs`；缺少它们时，产物落地会报告不可用，但目录和生成功能仍可使用。文件写入遵循 Session 当前的 `sandboxPolicy`，因此 `read-only` Session 会拒绝产物落地，`workspace-write` Session 可以在工作目录内写入。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

Host 服务为目标 origin 解析 Token，发送一次认证请求，并在 HTTP 401 时使用刷新后的 Token 重试一次。它拒绝超过 2 MiB 的响应正文，并用 Zod 校验每个接受的载荷。报表样例按 `sort_order` 升序返回；外部 snake_case 字段会映射为 Remote 可序列化的 JSON 数据。产物落地会重新读取任务详情，下载权威 HTTP(S) 产物地址，并写入 Session 工作目录下的 `.dsh/reports`。预期 API 失败以类型化结果返回，不会逃逸为传输异常。

模型工具只暴露后端 `selected` 标志已为租户启用的报表，以及状态为 `ENABLED` 的店铺。`report_jobs` 把 `listJobs` 的有界分页结果映射为当前运行摘要，`report_job` 把单个 `getJob` 详情映射为冻结参数、店铺标识、失败原因和产物元数据；两者都是只读且并发安全。`report_schedule` 校验相同的精确报表、单一店铺、参数对象、本地时间、重复方式和 IANA 时区，再通过 Schedule 服务创建一个 `new_once` 任务，其指令要求在每次触发时准备并提交该报表。`report_prepare` 使用 Ajv 按报表 JSON Schema 校验传入参数对象，并在与会话绑定的 `requestId` 下保存精确的单店铺请求。`report_generate` 提交前重新读取目录，通过交互式审批服务确认该精确请求，并在重试时复用同一个幂等键。成功结果会按相同 `requestId` 保留，因此重复调用返回原提交回执，不会创建第二个任务，也不会刷新状态。展示给用户的审批提示会按参数 Schema 标题和可读值（例如日期范围）归纳参数，而审批原因仍保留精确序列化参数以便审计。

</details>

<a id="further-exploration"></a>
## 延伸阅读

- [商户报表 Bundle](../merchant-report-bundle/README.zh.md) 将本 Host 服务与报表中心 UI 一同挂载。
- [企业账号](../enterprise-account/README.zh.md) 负责本包使用的 Access Token。
- [API Gateway](../../../docs/api-gateway.zh.md) 负责生成的 Remote 调用。

<a id="model-experience"></a>
## 模型体验

### `report_catalog`、`report_jobs`、`report_job`、`report_schedule`、`report_prepare` 和 `report_generate` 工具

#### 模型看到什么

六个工具的生成 Schema。`report_catalog` 返回已启用报表及其 JSON 参数 Schema 和已启用店铺。`report_jobs` 返回一页支持可选状态筛选的运行摘要，包含当前状态、时间戳和失败字段。`report_job` 返回单条运行的当前状态、冻结参数、店铺 ID、失败原因和产物元数据。`report_schedule` 返回已创建任务的 ID、标题、下次执行时间及每日或每周重复方式。`report_prepare` 返回短期 `requestId` 及精确的报表、店铺和参数。`report_generate` 返回已接受任务的 `taskId`、`QUEUED` 状态和创建时间。工具说明要求使用精确报表和单一店铺、创建定时任务前取得用户授权、交互提交前取得用户确认、为每次新运行重新准备，并通过 `report_jobs` 或 `report_job` 按需查询状态而不是自动轮询。

#### Token 影响

只要挂载商户报表服务，六个工具 Schema 就会在对应 Agent 作用域中消耗提示词 Token。每次调用都会把参数和规范 JSON 结果追加到模型历史。

#### KV Cache 影响

工具调用后只追加内容。新参数和结果不会使更早的可复用请求前缀失效；挂载或卸载商户报表服务会改变工具 Schema 集合。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- 仅支持立即生成任务；循环调度由 Schedule 服务拥有，不由本包存储。
- 交互式模型提交需要审批服务。已准备请求只保存在内存中，Host 重启后必须重新准备。
- 用户刷新任务列表后才能看到新状态。
- 产物落地会把下载字节写入 Session 工作区，但不会执行 HTML 或其他产物内容。
- 超过 2 MiB 的报表 API 响应会作为不安全的协议输入拒绝。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

无。

</details>
