---
description: "把本机多店登录配置、平台密码、共享采集计划，以及一次性登录与 Chrome 状态保存在一条 SQLite 域记录中。"
kind: "package-reference"
---

# @deepseek-ai/dsh-shop-management

[English](README.md) | 中文

## 概述

使用本包保存本机店铺资料、平台密码、一个共享的每日采集计划，以及采集任务使用的触发提示词。完整状态是路由到 SQLite 的一条 schema 校验过的 `shop_management` 存储域记录；`getState` 通过生成的 Typert Remote 方法暴露非秘密店铺状态，而 `resolveLoginAccount` 仅供独立登录 Skill 在 Host 侧使用。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用本包

在已有 `ctx.storageDomain` 和 Schedule 服务的组合中挂载本包。

| 字段 | 必填 | 含义 |
|---|---|---|
| `loginSkillName` | 是 | 写入采集触发提示词的已配置独立登录 Skill。 |

Client 读取 `getState`、`saveShop`、`deleteShop`、`resolveCollectionPrompt`、`saveCollectionSchedule`、`inspectLoginStatuses` 和 `getChrome`。密码只出现在新增或替换请求中，并保存在同一条 SQLite 状态记录里。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

本服务拥有原子本地持久化、计划对账和严格的 Google Chrome 检测。采集提示词只包含稳定的店铺 ID、平台与类别 ID 以及登录 Skill 名称。登录检测是一次性且可选的，不会写回持久化文档。

Chrome 检测在 Windows 上不会执行 `chrome.exe`，在 macOS 上也不会执行 Chrome 可执行文件：它通过隐藏、非交互的 PowerShell 查询读取 Windows 文件版本元数据，并直接读取 macOS `Info.plist`。Linux 只在候选文件存在时使用 `google-chrome --version`。

</details>

<a id="further-exploration"></a>
## 延伸阅读

- [多店设置 UI](../shop-management-ui/README.zh.md) 负责页面与控件。
- [多店 Bundle](../shop-management-bundle/README.zh.md) 挂载 Host 与 Client 包。

<a id="model-experience"></a>
## 模型体验

无；本包不注册模型工具。采集任务提示词只通过现有 Schedule 服务进入模型上下文。

#### KV Cache 影响

无。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- 登录、人工验证、浏览器控制和平台查询不属于本包。
- 登录状态是一次性页面结果，不会被持久化。
- 本包不保存查询结果或可复用的浏览器会话状态。
- 平台密码保存在 SQLite 数据库文件中。后端以 owner-only 权限创建缺失目录和文件，因此机密性依赖操作系统文件权限，而不是应用层加密。

### 开发备注

无。
