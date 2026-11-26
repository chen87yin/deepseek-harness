---
description: "通过一个企业 OIDC issuer 认证 Desktop，并只向 Client 暴露带租户范围的身份。"
kind: "package-reference"
---

# @deepseek-ai/dsh-enterprise-account

[English](README.md) | 中文

## 概述

使用企业 OIDC 账号登录 Desktop。Host 执行发现、带 PKCE 的 Authorization Code、token 刷新和 UserInfo 验证；Client 只接收安全账号状态。

## 目录

- [使用此包](#use-this-package)
- [配置](#configuration)
- [开发备注](#dev-note)
- [模型体验](#model-experience)
- [已知限制和后续工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用此包

在禁用 `deepseek-account` 和 `ui-settings-account` 后，将 `@deepseek-ai/dsh-enterprise-account` 挂载到 Desktop profile。为 Desktop 进程设置 `DSH_ENTERPRISE_AUTH=1`，使原生欢迎流程使用 `enterpriseAccount` Remote 接口，并删除 API Key 和稍后配置准入。

服务把 OIDC `sub` claim 用作 `userId`，并要求独立的 `tenant_id` claim。它把 access token 和 refresh token 保存为一条插件所有的 grant 记录，不通过 Remote 发布 token 或原始 claim。

<a id="configuration"></a>
## 配置

| 字段 | 默认值 | 含义 |
|---|---|---|
| `issuer` | 必填 | 精确 OIDC issuer 和发现基础地址，包含部署路径前缀 |
| `clientId` | `dsh-desktop` | 公共 Desktop OIDC client ID |
| `scopes` | `openid profile email offline_access` | 请求的 scopes |
| `refreshRetryDelayMs` | `60000` | 临时 Token 刷新失败后执行一次重试前的等待时间 |
| `requestTimeoutMs` | `30000` | 每次请求期限 |
| `attemptTimeoutMs` | `600000` | 整个交互式登录期限 |

授权服务必须接受 `/oauth/callback` 上的 `127.0.0.1` 动态端口、PKCE `S256`、`prompt=select_account`、`RS256` ID Token 和公共客户端 token 兑换。

Token 刷新采用单飞。首次临时刷新失败会在 `refreshRetryDelayMs` 后重试一次；连续两次临时失败会清除本地会话并返回企业登录。明确的 `invalid_grant` 拒绝会立即清除会话。

<a id="dev-note"></a>
## 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>

<a id="model-experience"></a>
## 模型体验

无。企业认证提供 Desktop 准入和账号身份，但不提供模型可见输入。

#### KV Cache 影响

无；企业账号状态不修改模型请求前缀。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制和后续工作

- **不支持远端 access-token 撤销** —— 账户或租户停用后，access-token 生命周期限制服务端拒绝的延迟。
