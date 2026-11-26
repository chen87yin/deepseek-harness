---
description: "在 Desktop 侧栏显示已认证企业账号，并提供显式退出登录。"
kind: "package-reference"
---

# @deepseek-ai/dsh-enterprise-account-ui

[English](README.md) | 中文

## 概述

在 Desktop 侧栏中显示当前企业用户和租户，并提供设置与当前账号退出登录。展开状态显示账号名称和租户，折叠状态保留头像并打开同一个账号菜单。启动器每 30 秒从企业账号 Remote 服务刷新账号数据和不含密钥的账号通知，并就地显示首次加载、模型网关续期暂停和退出登录失败。

## 目录

- [使用此包](#use-this-package)
- [开发备注](#dev-note)
- [模型体验](#model-experience)
- [已知限制和后续工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用此包

将本包与 `@deepseek-ai/dsh-enterprise-account` 一起挂载到 Desktop profile。浏览器入口先挂载企业账号包生成的 Remote 贡献，再注册 `settings.launcher` 账号入口并读取 `enterpriseAccount/getProfile`。账号菜单保留设置入口，并只支持退出当前账号；切换账号必须先退出登录，再重新登录。

<a id="dev-note"></a>
## 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>

<a id="model-experience"></a>
## 模型体验

无。账号入口只展示身份和退出登录控件。

#### KV Cache 影响

无；入口不修改模型请求。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制和后续工作

- **账号资料使用轮询刷新** — 账号主体资料每 30 秒刷新一次；令牌和会话生命周期仍由 `@deepseek-ai/dsh-enterprise-account` 管理。
