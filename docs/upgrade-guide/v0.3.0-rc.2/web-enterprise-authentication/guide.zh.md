---
kind: upgrade-guide
description: "默认 Web profile 现在启用企业 OIDC 和商户报表，并禁用内置 DeepSeek 账号与 API Key 模型路由。"
---

# 默认 Web profile 启用企业认证和商户报表

[English](guide.md) | 中文

## 变更

随附的 `web` profile 现在在 `@deepseek-ai/dsh-base` 和 `@deepseek-ai/dsh-web-app` 之后包含 `@deepseek-ai/dsh-enterprise-auth-bundle` 和 `@deepseek-ai/dsh-merchant-report-bundle`。企业认证 bundle 禁用内置 DeepSeek 账号与 API Key 模型路由，把文件凭据提供方替换为操作系统 Keyring，并使用企业模型网关。Web 不打开 OIDC 登录页面，而是复用匹配的 Desktop 企业登录以及相同的账号级 Session 和 storage 数据。商户报表 bundle 添加已认证的报表中心，并要求设置 `DSH_MERCHANT_REPORT_API_BASE`。

只有当已有 Web profile 的组合包列表与原先的 `dsh-base` 加 `dsh-web-app` 默认值完全一致时，app-boot 才会自动迁移它。自定义 Web 组合包选择保持不变，需要显式添加所需的每个 bundle。运行中的 Web 进程不监听账号变更。

## 迁移

1. 使用与 Desktop 相同的 `DSH_HOME`、`DSH_ENTERPRISE_ISSUER`、非默认 `DSH_ENTERPRISE_CLIENT_ID` 和 `DSH_MERCHANT_REPORT_API_BASE` 重启 Web。在启动 Web 前，将部署专用值设置到启动环境中。
2. 打开 `$DSH_HOME/profiles/web/package.json`，检查 `dsh.profile.bundles`。如果列表恰好为 `["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app"]`，下次启动会应用新的默认值。如果列表包含自定义 bundle，请添加每个缺少且需要的 bundle：

   ```sh
   dsh plugin --profile web add @deepseek-ai/dsh-enterprise-auth-bundle
   dsh plugin --profile web add @deepseek-ai/dsh-merchant-report-bundle
   ```

3. 重启 Web。确认无需 OIDC 登录页面即可显示已有的 Desktop 企业账号、提供企业模型、显示报表中心，并显示相同的 Session 与 storage 数据。之后在 Desktop 更改账号时，再次重启 Web。
4. 如果必须保留内置 DeepSeek 账号或 API Key 模型路由，请选择不包含 `@deepseek-ai/dsh-enterprise-auth-bundle` 的自定义 profile。排除 `@deepseek-ai/dsh-merchant-report-bundle` 可隐藏报表中心。
