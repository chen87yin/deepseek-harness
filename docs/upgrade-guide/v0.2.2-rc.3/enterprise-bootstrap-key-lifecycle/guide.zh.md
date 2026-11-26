---
kind: upgrade-guide
description: "企业 bootstrap 响应移除 renewable，并停止使用 B0475 表示租户过期。"
---
# 企业 bootstrap Key 生命周期

[English](guide.md) | 中文

## 变更

企业 `/api/v1/desktop/bootstrap` 响应不再定义 `modelGateway.renewable`。旧后端如果仍发送该字段，Desktop 会忽略。Key 续期现在只由 `expiresAt` 控制：1 小时续期窗口、调度以及 `expiresAt` 连续不变的暂停机制保持不变。

非敏感账号通知不再包含 `reason` 字段，因为 `expiresAt` 连续不变现在是唯一暂停条件。Desktop 不再对 `B0475` 做特殊处理，也不再把它映射为 `TENANT_EXPIRED` 或企业退出登录。后端必须停止返回 `B0475`。

## 迁移

1. 从 Java bootstrap 响应及其 schema 中移除 `modelGateway.renewable`。
2. 删除返回 `B0475` 的响应路径；改用其余已定义的认证与网关失败。
3. 重启 Java 服务，并使用带 `model_gateway` scope 的 access token 调用 bootstrap。确认 `data.modelGateway` 只包含 `baseUrl`、`apiKey`、`expiresAt` 和 `configVersion`，不再包含 `renewable`。
4. 重启 Desktop，确认账号区域不再仅因 bootstrap 字段显示租户到期续期提示。
