---
description: "为 DSH Web 与 Desktop 安装企业 OIDC 认证，并禁用内置 DeepSeek API Key 与账号界面。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-enterprise-auth-bundle

[English](README.md) | 中文

## 概述

将 DSH Web 与 Desktop 的企业 OIDC 认证作为一个 profile 层安装。该 bundle 禁用内置 DeepSeek API Key 与账号模型路由，把文件凭据存储替换为操作系统凭据管理器，启用显式 Typert 发现，挂载企业账号提供方，并将已认证会话连接到账号级模型网关。

## 目录

- [安装](#install)
- [配置](#configuration)
- [开发备注](#dev-note)
- [模型体验](#model-experience)
- [已知限制和后续工作](#known-limitations-and-deferred-work)

-----

<a id="install"></a>
## 安装

随附的 `desktop` 和 `web` profile 默认包含此 bundle。只有当已有 Web profile 的组合包列表与原先的 `dsh-base` 加 `dsh-web-app` 默认值完全一致时，app-boot 才会升级它；自定义 Web 选择保持不变。

如果已有自定义 Web profile 的组合包列表被保留，可显式添加此 bundle：

```sh
dsh plugin --profile web add @deepseek-ai/dsh-enterprise-auth-bundle
```

Web 加载此 bundle 时，profile 启动器会在 Session 与 storage 配置前读取共享企业账号记录，验证其 issuer 和 client ID，并应用得到的账号范围。Web 复用已有的 Desktop 登录，不打开 OIDC 登录页面；更改已保存账号后，需要重启 Web。

开发环境启动 Desktop 时设置 `DSH_ENTERPRISE_AUTH=1`。打包构建在提供 `DSH_ENTERPRISE_ISSUER` 时会把 issuer 嵌入应用，并自动启用企业认证。生产构建必须使用 HTTPS issuer。测试部署可以显式将 `DSH_ENTERPRISE_AUTH_HTTP_ORIGIN` 设置为同一 HTTP origin。

<a id="configuration"></a>
## 配置

| 环境变量 | 含义 |
|---|---|
| `DSH_ENTERPRISE_ISSUER` | 精确 OIDC issuer URL，可带路径前缀 |
| `DSH_ENTERPRISE_CLIENT_ID` | 公共 Desktop client ID；默认 `dsh-desktop` |
| `DSH_ACCOUNT_SCOPE` | 显式账号范围；设置后 Web 启动不会用已保存会话的范围替换它 |
| `DSH_ENTERPRISE_AUTH` | 必须为 `1` 才强制 Desktop 准入 |
| `DSH_ENTERPRISE_AUTH_HTTP_ORIGIN` | 可选测试专用 HTTP origin 例外 |

打包时设置 `DSH_ENTERPRISE_ISSUER`，将 issuer 嵌入已安装应用。打包应用在既没有嵌入 issuer、也没有启动环境变量时拒绝启动，不会以未配置的企业认证继续运行。非根 issuer 路径会改变 discovery 与 token URL，企业模型网关请求则仍以 issuer origin 为根。

<a id="dev-note"></a>
## 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

模型网关条目使用 `DSH_ENTERPRISE_ISSUER` 作为 API 源，并与 OIDC 令牌处理保持分离。媒体工具条目增加 `generate_image` 与 `generate_video`；`generate_image` 也可编辑选定的会话图片，并把生成媒体保存为账号级附件。

</details>

<a id="model-experience"></a>
## 模型体验

无。该 bundle 修改认证组合，不增加模型可见输入。

#### KV Cache 影响

无；该 bundle 不修改模型请求前缀。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制和后续工作

- **账号切换需要重启 Host** —— 登录会切换账号存储范围并重启 Host；应用内账号切换仍不受支持。
- **Web 没有登录流程，也不监听账号变更** —— Web 只在启动时解析已保存账号的范围，更改账号后必须重启 Web。
