---
description: "使用当前企业租户调用商户报表 API，并向 Client 暴露类型化报表、店铺、任务和产物结果。"
kind: "package-reference"
---

# @deepseek-ai/dsh-merchant-report

[English](README.md) | 中文

## 概述

使用本包加载商户报表样例、修改租户共享的报表选择、提交立即生成任务、读取报表产物，并将一个产物保存到当前 Session 工作区以供对话引用。Access Token 始终保留在 Host，浏览器只接收经过校验的类型化结果。本包不负责定时调度，也不执行 RPA 任务。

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

API origin 必须与企业账号 issuer origin 一致，Host 才能解析并刷新 Bearer Token。

目录和生成功能需要 `enterpriseAccount`。将产物加入对话还额外需要 `sessions`、`workingDirectory` 和 `fs`；缺少它们时，产物落地会报告不可用，但目录和生成功能仍可使用。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

Host 服务为目标 origin 解析 Token，发送一次认证请求，并在 HTTP 401 时使用刷新后的 Token 重试一次。它拒绝超过 2 MiB 的响应正文，并用 Zod 校验每个接受的载荷。报表样例按 `sort_order` 升序返回；外部 snake_case 字段会映射为 Remote 可序列化的 JSON 数据。产物落地会重新读取任务详情，下载权威 HTTP(S) 产物地址，并写入 Session 工作目录下的 `.dsh/reports`。预期 API 失败以类型化结果返回，不会逃逸为传输异常。

</details>

<a id="further-exploration"></a>
## 延伸阅读

- [商户报表 Bundle](../merchant-report-bundle/README.zh.md) 将本 Host 服务与报表中心 UI 一同挂载。
- [企业账号](../enterprise-account/README.zh.md) 负责本包使用的 Access Token。
- [API Gateway](../../../docs/api-gateway.zh.md) 负责生成的 Remote 调用。

<a id="model-experience"></a>
## 模型体验

无。本包不注册模型工具，也不增加模型可见上下文。

#### KV Cache 影响

无。报表数据保留在 Host 和 Client UI 状态中，不改变模型请求前缀。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- 仅支持立即生成任务；循环调度不属于本包。
- 用户刷新任务列表后才能看到新状态。
- 产物落地会把下载字节写入 Session 工作区，但不会执行 HTML 或其他产物内容。
- 超过 2 MiB 的报表 API 响应会作为不安全的协议输入拒绝。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

无。

</details>
