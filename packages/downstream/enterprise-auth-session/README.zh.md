---
description: "验证已保存的企业 OIDC 会话，并为 Web 与 Desktop 推导共同账号范围。"
kind: "package-library"
---

# @deepseek-ai/dsh-enterprise-auth-session

[English](README.md) | 中文

## 概述

验证已保存的企业 OIDC 会话，并为 DSH Web 与 Desktop 一致地推导账号范围。企业账号服务和 Web profile 启动前加载器使用此库，通过同一实现拒绝格式错误的记录以及其他 issuer 或 client ID。

## 目录

- [使用此包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制和后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用此包

### 何时使用

当代码已经获得一条序列化的企业凭据记录，并且需要在 Cordis profile 激活前验证它或确定账号范围时，使用此库。`@deepseek-ai/dsh-enterprise-account` 在 Host 会话读取中使用它；`@deepseek-ai/dsh-enterprise-auth-bundle` 在 Web Session 与 storage 配置前使用它。

### 入口

```ts
import { enterpriseAccountScopeFromRecord } from '@deepseek-ai/dsh-enterprise-auth-session'

const record: unknown = {}
const scope = enterpriseAccountScopeFromRecord(record, 'https://auth.example.com', 'dsh-desktop')
```

匹配的 grant 返回 SHA-256 账号范围。记录缺失或属于其他 issuer 或 client ID 时返回 `null`；非 grant 或格式错误的会话会抛出错误。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节——点击展开</summary>

该库解析插件自定义的 grant payload，规范化配置的 issuer，并对已保存的规范化 issuer 加已认证用户 ID 计算哈希。调用方负责 Keyring 访问和 token 刷新。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [企业账号](../enterprise-account/README.zh.md) - OIDC 登录、刷新和安全账号状态。
- [企业认证 bundle](../enterprise-auth-bundle/README.zh.md) - Web 与 Desktop profile 组合。
- [企业认证参考](../../../docs/enterprise-desktop-authentication.zh.md) - 跨包流程和存储隔离。

-----

<a id="model-experience"></a>
## 模型体验

无。已保存会话验证会影响账号存储选择，但不增加模型可见输入。

#### KV Cache 影响

无；已保存会话验证不修改模型请求前缀。

## 已知限制和后续工作

<a id="known-limitations-and-deferred-work"></a>

- 此库只验证已保存数据，不访问操作系统 Keyring，也不刷新 token。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
