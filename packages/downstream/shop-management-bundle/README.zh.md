---
description: "挂载 Host 服务与设置 UI 的可安装多店配置 profile 层。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-shop-management-bundle

[English](README.md) | 中文

## 概述

随包提供的 Desktop 和 Web profile 默认包含本 Bundle。它挂载多店 Host 服务与设置 UI，把 Host 包加入 Typert 注册，并为店铺文档和登录 Skill 提供部署默认值。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用本包

随包提供的 Desktop 和 Web profile 包含本 Bundle。其他 profile 可运行以下命令加入：

```text
dsh plugin --profile desktop add @deepseek-ai/dsh-shop-management-bundle
```

将 `DSH_SHOP_MANAGEMENT_LOGIN_SKILL` 设置为独立登录 Skill 名称。bundle 将 `shop_management` 域路由到 SQLite，数据库默认位于 `dshHomePath('storages', 'shop-management.sqlite')`。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

补丁重述共享 Typert 包列表并追加 `@deepseek-ai/dsh-shop-management`，然后插入 Host 与 Client 行。不挂载报表或登录 Bridge 包。

</details>

<a id="further-exploration"></a>
## 延伸阅读

- [店铺管理 Host](../shop-management/README.zh.md) 负责持久化与 Remote 方法。
- [多店设置 UI](../shop-management-ui/README.zh.md) 负责页面。

<a id="model-experience"></a>
## 模型体验

无。

#### KV Cache 影响

无。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- Bundle 不实现平台登录或平台查询。
- Typert 配置替换要求 Bundle 列出共享包集合。

### 开发备注

无。
