---
description: "把已认证的企业账号连接到模型网关，将聊天模型投影到 pi-ai，并使用平台目录生成图片或视频。"
kind: "package-reference"
---

# @deepseek-ai/dsh-enterprise-model-gateway

[English](README.md) | 中文

## 概述

企业 OIDC 登录后，使用本包从 bootstrap 获取该账号的模型网关地址和 Key，再读取平台级模型目录。本包把聊天可选模型注册为一个 pi-ai 路由，修复所选 Provider 没有已注册适配器的 Agent 选择，并允许 Agent 使用目录中的生成模型创建图片或视频。完整目录与 OIDC Access Token、模型网关 Key 始终留在 Host。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

将本包与企业账号 Provider、处于休眠状态的 `llm-pi-ai` Provider 一起挂载。

### 选择本包

当统一企业部署的 bootstrap 接口返回账号专属的 OpenAI 兼容网关和 Key，且 model-catalog 接口返回平台模型能力时选择本包。由用户自行管理端点和凭据时，使用普通 pi-ai Provider 设置。

### 最小配置

```yaml
- id: enterprise-model-gateway
  name: '@deepseek-ai/dsh-enterprise-model-gateway'
  config:
    apiBaseUrl: https://auth.example.com
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `apiBaseUrl` | 必填 | 提供 `/api/v1/desktop/bootstrap` 和 `/api/v1/desktop/model-catalog` 的企业 API 源 |
| `settingsNamespace` | `llm-pi-ai` | 接收聊天 Provider 配置的设置条目 |
| `providerId` | `enterprise-model-gateway` | 模型选择中使用的稳定路由 |
| `displayName` | `Enterprise Model Gateway` | Provider 显示名称 |
| `refreshLeadMs` | 1 小时 | Key 剩余有效期达到该值时开始后台刷新 |
| `catalogRefreshIntervalMs` | 1 小时 | 平台模型目录刷新间隔 |
| `retryDelayMs` | 60 秒 | `B0466` 续期失败后执行一次自动重试前的等待时间 |
| `requestTimeoutMs` | 30 秒 | bootstrap 与模型目录请求的截止时间 |
| `generationTimeoutMs` | 10 分钟 | 单次图片生成请求与结果下载的截止时间 |
| `videoGenerationTimeoutMs` | 20 分钟 | 视频提交、轮询与结果下载的完整截止时间 |
| `videoPollIntervalMs` | 2 秒 | 异步视频状态请求之间的等待时间 |

上面的表格是企业专用包全部可接受字段的权威来源。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

插件从 `enterpriseAccount` 获取仅限同源使用的 Access Token 租约，调用 bootstrap，校验返回的 `sub` 和租户与已认证身份一致，并使用同一 Access Token 调用平台 model-catalog endpoint。它在 Host 状态中保留经过校验的完整目录。它通过 `credentials` 保存网关 Key，并通过 `settings` 写入一个 OpenAI 兼容聊天 Provider 配置，只使用 `capabilities.chat` 与 `selectableInChat` 都为 true 的模型。上下文窗口、输出 token 能力、文本和图片输入以及推理强度映射来自目录。Provider 配置使用 `system` 而不是 OpenAI 的 `developer` 角色，因为私有兼容网关可能拒绝后者。Agent 创建或 Provider 注册变化时，本包检查每个会话选中的 Provider；若该 Provider 没有已注册适配器，就保留企业目录中同名的聊天模型，否则选择第一个聊天可选模型，并把替换选择记录到会话中。仍已注册的 Provider 不会被改写。

独立的 tool-enterprise-media 包注册 `generate_image` 和 `generate_video`。图片生成默认使用目录中第一个支持图片生成的模型；调用方也可以指定其他模型。它向 `/images/generations` 发送 OpenAI 兼容请求，接受 base64 或 HTTPS 结果 URL，校验图片字节与大小，并在网关 Key 被拒绝时刷新一次。调用方选择会话图片时，同一图片模型目录和请求链路通过 `/images/edits` multipart 数据支持编辑。视频生成选择第一个支持视频生成的模型，提交 `POST /videos`，轮询 `GET /videos/{id}`，完成后再下载 `GET /videos/{id}/content`，并校验 MP4 或 WebM 字节。各工具都把结果保存为账号级持久附件。聊天模型列表仍然排除生成模型。

Access Token 被拒绝时强制续期一次，再重试失败请求。目录临时失败时保留最后一次有效目录并刷新凭据，不用失败响应替换目录。在续期窗口内再次收到相同 `expiresAt` 时停止 Key 续期；目录刷新仍按独立周期运行。账号 UI 会显示不含密钥的续期暂停通知。`B0466` 只执行一次重试，不会在后台反复调度。并发刷新共享同一请求。Agent 步骤在产生输出前因 `AUTH` 失败时刷新凭据，并通过失败步骤扩展点请求一次重试。退出登录或会话确定失效时删除 Key、路由和保留目录。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [企业账号](../enterprise-account/README.zh.md)——管理 OIDC 身份和同源 Token 解析。
- [模型目录协议](../../../.agents/notes/implemented/architecture/2026-11-23-enterprise-model-catalog-protocol.zh.md)——管理平台目录字段和 Java 后端约定。
- [pi-ai 适配器](../../llm/llm-pi-ai/README.zh.md)——管理 OpenAI 兼容传输与模型配置。
- [附件](../../attachment/attachment/README.zh.md)——管理经过校验的持久图片存储与模型请求版本。
- [设置](../../settings/settings/README.zh.md)——管理实时 Profile 更新。
- [凭据](../../credentials/credentials/README.zh.md)——管理账号级秘密存储。

-----

<a id="model-experience"></a>
## 模型体验

间接影响，通过修复并记录到 Agent 的模型选择；请求组装和 Provider 适配器拥有模型可见请求。

#### KV Cache 影响

无直接影响；本包不改变模型消息或工具。修复不可路由的 Provider 会改变会话的模型选择，后续请求使用新路由；仅刷新目录不会使模型请求前缀复用失效。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **bootstrap 必须与企业 issuer 同源**——API 使用独立源时，需要补充 Token Audience 和允许源约定。
- **视频生成目前只支持文生视频**——当前适配器接受提示词、可选供应商尺寸和时长；源图生视频和视频编辑需要后续适配器。
- **生成的视频使用 OpenAI Video 任务协议**——企业网关必须为 `videoGeneration` 模型提供 `POST /videos`、`GET /videos/{id}` 和 `GET /videos/{id}/content`。
- **聊天路由只接受文本和图片输入**——目录把带音频或视频输入的聊天模型作为协议错误拒绝。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
