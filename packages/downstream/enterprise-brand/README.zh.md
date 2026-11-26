---
description: "在 Web 与 Desktop 客户端中应用十禾经智产品标志和名称。"
kind: "package-reference"
---

# @deepseek-ai/dsh-enterprise-brand

[English](README.md) | 中文

## 概述

在侧栏和空白首页标题前显示十禾经智产品标志。本包提供独立的浅色与深色图形和中文产品简称。企业 bundle 会禁用上游品牌包，并用这组下游填充替代。

## 目录

- [使用此包](#use-this-package)
- [开发备注](#dev-note)
- [模型体验](#model-experience)
- [已知限制和后续工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用此包

在同时声明 `sidebar.brand.mark`、`sidebar.brand.name` 和 `conversation.hero.brand.mark` 的 Web 或 Desktop profile 中挂载本包。企业 bundle 负责完成该组合。插件注册全部三个声明，一起撤回，并可在 HMR 后恢复。

<a id="dev-note"></a>
## 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>

<a id="model-experience"></a>
## 模型体验

无；本包只占用于视觉品牌 slot。

#### KV Cache 影响

无；品牌不修改模型请求。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制和后续工作

- **完整产品名仍由外壳管理** — Desktop 元数据和登录页在此包之外设置完整名称。
