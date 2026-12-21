---
description: "将 DeepSeek Harness 凭据存入操作系统凭据管理器，而不是文件。"
kind: "package-reference"
---

# @deepseek-ai/dsh-credentials-keyring

[English](README.md) | 中文

## 概述

使用 `@napi-rs/keyring` 将凭据引用和插件记录存入 Windows Credential Manager、macOS Keychain 或 Linux Secret Service。该 Provider 提供标准的 `ctx.credentials` 服务，仅把启动环境变量作为引用后备来源。

## 目录

- [使用此包](#use-this-package)
- [开发备注](#dev-note)
- [模型体验](#model-experience)
- [已知限制和后续工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用此包

```yaml
- id: credentials
  name: '@deepseek-ai/dsh-credentials-keyring'
  config:
    service: com.shine-ai.harness.credentials
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `service` | `com.shine-ai.harness.credentials` | 平台凭据管理器中显示的服务名 |
| `legacyFile` | 未设置 | 一次性导入并在完整迁移后删除的本地 YAML 凭据文档 |

每个引用和记录都作为单独项目存入操作系统凭据管理器。空值会被拒绝。记录只保存凭据 seam 的 JSON 安全记录，不会写入 YAML 凭据文件。`legacyFile` 指向 version 1 凭据文档时，所有条目会复制到 Keyring，只有全部成功后才删除明文文件。省略或为 null 的 `refs` 或 `records` 段按空段处理，与本地凭据 Provider 的文档格式一致。

<a id="dev-note"></a>

<a id="dev-note"></a>
## 开发备注

旧数据迁移只服务于从 `dsh-credentials-local` 的过渡。迁移接受带版本且可省略 `refs` 和 `records` 段的文档，导入全部条目后才删除文件，并拒绝未知顶层字段，避免误删无关数据。

<a id="model-experience"></a>
## 模型体验

仅通过凭据消费者间接影响模型调用，这些消费者拥有凭据所授权的全部模型可见行为。

#### KV Cache 影响

无。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制和后续工作

- **Linux 存储后端取决于桌面会话** —— Provider 要求可用的 Secret Service，不会回退到重启后丢失的 keyutils。
- **记录并发更新只在单个 Provider 实例内串行化** —— Desktop 的单实例保护会阻止受支持应用中的并发 Host 更新。
