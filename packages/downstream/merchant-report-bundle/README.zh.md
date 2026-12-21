---
description: "将商户报表 Host 服务和报表中心 Client 页面加入可安装的 dsh profile。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-merchant-report-bundle

[English](README.md) | 中文

## 概述

随包提供的 Desktop 和 Web profile 默认包含本 Bundle，因此两者都无需安装额外插件即可使用商户报表生成和运行记录。其他 profile 可以将本 Bundle 作为一层加入或移除。它挂载 Host API 集成、Client 报表中心以及生成的 Remote 包注册。在 Windows 上，它还会启动本地电商 agent bridge，为同机应用提供 Chrome 登录和报表生成能力。移除 Bundle 后，下一次启动 profile 时侧栏入口和服务一并移除。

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

随包提供的 Desktop 和 Web profile 默认包含本 Bundle。其他已提供企业账号和 Typert Loader 的 profile 可用以下命令加入本 Bundle，或在移除后重新安装：

```text
dsh plugin --profile desktop add @deepseek-ai/dsh-merchant-report-bundle
dsh plugin --profile desktop remove @deepseek-ai/dsh-merchant-report-bundle
```

将 `DSH_MERCHANT_REPORT_API_BASE` 设置为报表 API 基址，通常为 `https://host/api/v1`。缺少该值会使 Host 行在加载时失败。产物使用其他来源时，将 `DSH_MERCHANT_REPORT_ARTIFACT_ORIGINS` 设置为这些 HTTP(S) origin 的逗号分隔列表，使 Host 可以为对话引用下载产物，同时不接受任意 URL。

在 Windows 上，本 Bundle 还会挂载 `@deepseek-ai/dsh-ecom-agent-bridge`。Bridge 默认使用 `ProgramFiles` 下的 Chrome，并将模板、标记、任务和工作区数据放在 `%LOCALAPPDATA%` 下（`ecom-chrom-bridge` 与 `DeepSeek Harness\ecom-agent-bridge\tasks`）。可在宿主进程中设置 `DSH_ECOM_AGENT_BRIDGE_*` 环境变量，或覆盖 `ecom-agent-bridge` 行来修改这些路径；完整映射见[桥接参考](../ecom-agent-bridge/README.zh.md)。非 Windows 宿主会禁用 Bridge 行。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

补丁更新现有 `typert-loader` 包列表，并插入 `merchant-report`、`merchant-report-ui` 以及受 Windows 平台控制的 `ecom-agent-bridge` 三行。Host 包拥有 HTTP 认证与校验，Client 包拥有全部可见报表界面，Bridge 包拥有本地 Named Pipe、Chrome 生命周期和临时 Agent 执行。

</details>

<a id="further-exploration"></a>
## 延伸阅读

- [商户报表 Host](../merchant-report/README.zh.md) 负责认证 API。
- [报表中心 UI](../merchant-report-ui/README.zh.md) 负责 Client 页面。
- [Web 应用 Bundle](../../bundle/web-app/README.zh.md) 提供 UI 使用的 shell Slots。

<a id="model-experience"></a>
## 模型体验

经由插入的 Host 与 Client 包间接提供，二者都不增加模型可见行为。

#### KV Cache 影响

无。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- Bundle 依赖企业账号认证，不自行创建账号会话。
- 定时报表执行不属于本 Bundle。
- API 基址保持为部署配置，而不是 Bundle 常量。
- profile 补丁会替换完整的 `typert-loader.packages` 数组。上游组合新增其他 Typert 贡献者时，必须将其与 `file-reference`、`enterprise-account` 和 `merchant-report` 一并加入本 Bundle 补丁。
- 电商 agent bridge 仅在 Windows 上运行，其他宿主会将其禁用。
- 电商 agent bridge 为当前用户发布一个发现文件，因此同一时间只能运行一个提供 Bridge 服务的 DSH 进程。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

无。

</details>
