---
description: "维护在上游组件组之外的下游专用认证和产品集成。"
kind: "package-group"
---

# 下游集成

[English](README.md) | 中文

## 概述

该组包含由下游部署维护的集成。Desktop profile 默认挂载企业 bundle；其他 profile 会显式挂载或禁用这些包。这里的包不修改上游能力实现。

## 目录

- [包](#packages)
- [相关文档](#related-documentation)
- [开发备注](#dev-note)

-----

<a id="packages"></a>
## 包

| 包 | 职责 |
|---|---|
| [`credentials-keyring/`](credentials-keyring/README.zh.md) | Desktop 部署使用的操作系统凭据管理器提供方 |
| [`enterprise-account/`](enterprise-account/README.zh.md) | 企业 OIDC 账号登录和租户范围身份 |
| [`enterprise-account-ui/`](enterprise-account-ui/README.zh.md) | 侧栏企业身份和退出登录 UI |
| [`enterprise-brand/`](enterprise-brand/README.zh.md) | 企业侧栏与空白首页产品身份 |
| [`enterprise-media/`](enterprise-media/README.zh.md) | 通过认证流式返回生成视频附件 |
| [`enterprise-media-ui/`](enterprise-media-ui/README.zh.md) | 生成图片与视频的 Conversation 呈现 |
| [`enterprise-model-gateway/`](enterprise-model-gateway/README.zh.md) | 账号级模型网关启动配置与 pi-ai 路由 |
| [`enterprise-model-startup/`](enterprise-model-startup/README.zh.md) | profile 启动期间有界同步企业模型提供方 |
| [`tool-enterprise-media/`](tool-enterprise-media/README.zh.md) | 面向模型的企业图片与视频生成及持久附件 |
| [`ecom-agent-bridge/`](ecom-agent-bridge/README.zh.md) | 用于 Chrome 登录和报表生成 Agent 的本地 Windows Named Pipe Bridge |
| [`enterprise-auth-session/`](enterprise-auth-session/README.zh.md) | 共享的已保存会话验证和账号范围推导 |
| [`enterprise-auth-bundle/`](enterprise-auth-bundle/README.zh.md) | 可安装的 Web 与 Desktop 认证 profile 层 |
| [`profile-connector-sync/`](profile-connector-sync/README.zh.md) | Web 与 Desktop 之间已启用官方连接器的共享同步 |
| [`merchant-report/`](merchant-report/README.zh.md) | 商户报表 HTTP 集成与生成的 Client Remote 贡献 |
| [`merchant-report-ui/`](merchant-report-ui/README.zh.md) | 商户报表目录、生成表单与运行记录 UI |
| [`merchant-report-bundle/`](merchant-report-bundle/README.zh.md) | 商户报表 Host 与 Client 插件的可安装 profile 层 |
| [`platform-login/`](platform-login/README.zh.md) | 用于打开并登录 Chrome 平台数据后台的打包 Skill |
| [`shop-management/`](shop-management/README.zh.md) | 本机多店配置、密码、共享计划和触发提示词 |
| [`shop-management-ui/`](shop-management-ui/README.zh.md) | 多店账号、采集内容、计划和 Chrome 检测的设置页 |
| [`shop-management-bundle/`](shop-management-bundle/README.zh.md) | shop-management Host 与 Client 插件的可安装 profile 层 |

-----

<a id="related-documentation"></a>
## 相关文档

- [下游包规则](AGENTS.md) - 放置位置、扩展点使用和本地验证。
- [企业桌面子系统](../../docs/subsystems/enterprise-desktop.zh.md) - 公开账号类型、服务与事件所有权和运行时边界。
- [企业桌面认证与模型网关](../../docs/enterprise-desktop-authentication.zh.md) - OIDC、模型网关、存储和 Desktop 的端到端集成约定。

-----

<a id="dev-note"></a>
## 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
