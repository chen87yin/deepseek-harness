---
description: "管理本机多店账号、采集内容、共享计划、登录状态和 Google Chrome 检测的设置页。"
kind: "package-reference"
---

# @deepseek-ai/dsh-shop-management-ui

[English](README.md) | 中文

## 概述

使用本包添加“多店配置”设置分区。它编辑非秘密的店铺资料与密码，调整共享采集计划，通过 Host 构造的提示词启动立即采集，显示临时登录状态，并检测 Google Chrome。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用本包

在 shop-management Host 服务、本地化、设置壳、工作区和 UI 基础组件旁挂载本包。它注册一个 ID 为 `multi-shop` 的 `settings.section`。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

页面模型在进入时一次性加载状态、登录状态和 Chrome，并只把状态保存在页面内存中。密码输入只保存在组件本地，不进入模型快照。保存新账号后会重新加载页面状态并返回店铺列表。所有产品文案由本地化字典拥有。

</details>

<a id="further-exploration"></a>
## 延伸阅读

- [店铺管理 Host](../shop-management/README.zh.md) 负责持久化和 Remote 方法。
- [设置壳](../../client/ui-settings/README.zh.md) 负责分区协议。

<a id="model-experience"></a>
## 模型体验

无。

#### KV Cache 影响

无。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- 实际组装页面的浏览器验证需要已挂载的 profile bundle。
- 登录和平台查询行为不属于本包。

### 开发备注

无。
