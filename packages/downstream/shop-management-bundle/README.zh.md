---
description: "挂载 Host 服务与设置 UI 的可安装多店配置 profile 层。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-shop-management-bundle

[English](README.md) | 中文

## 概述

随包提供的 Desktop 和 Web profile 默认包含本 Bundle。它挂载多店 Host 服务、设置 UI 与打包的登录 Skill，把店铺状态路由到本地 SQLite 数据库，并为登录 Skill 提供部署默认值。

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

将 `DSH_SHOP_MANAGEMENT_LOGIN_SKILL` 设置为独立登录 Skill 名称。bundle 将 `shop_management` 域路由到 `dshHomePath('storages', 'shop-management.sqlite')` 下的 SQLite，并默认挂载打包的 `platform-login` Skill。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

补丁注册 SQLite 存储后端，只把 `shop_management` 域路由到该后端，然后插入 Host、打包登录 Skill 与 Client 行。它同时重述共享 `storage-domain` 默认路由，后续部署补丁应负责进一步的共享路由覆盖。不挂载报表 Bridge 包。

</details>

<a id="further-exploration"></a>
## 延伸阅读

- [店铺管理 Host](../shop-management/README.zh.md) 负责持久化与 Remote 方法。
- [平台登录 Skill](../platform-login/README.zh.md) 负责 Chrome 数据后台登录行为。
- [多店设置 UI](../shop-management-ui/README.zh.md) 负责页面。

<a id="model-experience"></a>
## 模型体验

通过打包的 `platform-login` 提供方间接提供：它向会话目录贡献登录 Skill。

#### KV Cache 影响

无。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- Bundle 不实现平台查询；打包的登录 Skill 只准备所需的 Chrome 数据后台标签页。
- 重述共享 storage-domain 路由是 Bundle 拥有的覆盖；需要自定义存储路由的部署应把相应覆盖放在本 Bundle 之后。

### 开发备注

无。
