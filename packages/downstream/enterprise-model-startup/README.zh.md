---
description: "在 profile 启动期间以有界、非致命诊断同步一次企业模型网关。"
kind: "package-reference"
---

# @deepseek-ai/dsh-enterprise-model-startup

[English](README.md) | 中文

## 概述

在企业模型网关的 Host 服务挂载后同步模型网关，使用有界重试和仅追加诊断。没有账号 scope 的冷启动会立即返回。后续登录和账号 scope 重启会在新的 Host 进程中运行同一同步。

## 目录

- [使用此包](#use-this-package)
- [开发备注](#dev-note)
- [模型体验](#model-experience)
- [已知限制和后续工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用此包

在 `@deepseek-ai/dsh-enterprise-model-gateway` 之后挂载本行。插件注入 `enterpriseModelGateway` 与 `llm`，按有界延迟重试提供方投影，并写入 `profiles/desktop/logs/desktop-model-startup.jsonl`。同步失败只发出警告，不中止 profile。

<a id="dev-note"></a>
## 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>

<a id="model-experience"></a>
## 模型体验

间接影响：让已登录的企业提供方和目录在首次模型选择前可用。

#### KV Cache 影响

无；插件不修改提示词或请求内容。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制和后续工作

- **诊断限于单个进程** — JSONL 文件记录一次启动运行，不跨 Host 代次聚合失败。
