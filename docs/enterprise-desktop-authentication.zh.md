# 企业 Web 与 Desktop 认证及模型网关

[English](enterprise-desktop-authentication.md) | 中文

## 概述

本参考文档定义单一企业 OIDC issuer、DSH Web 与 Desktop 以及企业模型网关之间的当前集成方式。Desktop 只允许已认证的企业账号进入，并打开 OIDC 登录流程。Web 不打开登录页面，而是复用共享操作系统 Keyring 中匹配的 Desktop 登录。两者随后使用相同的账号级网关、Session 与 storage 数据。token 和网关 Key 保存在操作系统凭据管理器中。各 package README 负责包级配置；本页负责跨包流程和面向后端的协议。

## 目录

- [范围与组件](#scope-and-components)
- [身份与租户规则](#identity-and-tenant-rules)
- [OIDC 客户端约定](#oidc-client-contract)
- [模型网关凭据与目录](#model-gateway-bootstrap-contract)
- [Token 与 Key 生命周期](#token-and-key-lifecycle)
- [凭据存储与账号隔离](#credential-storage-and-account-isolation)
- [Web 与 Desktop 准入与打包](#desktop-admission-and-packaging)
- [失败与恢复](#failure-and-recovery)
- [验证状态与剩余工作](#verification-status-and-remaining-work)
- [进一步探索](#further-exploration)
- [Dev Note](#dev-note)

-----

<a id="scope-and-components"></a>
## 范围与组件

该部署为所有客户使用一个企业 IdP，同时把应用登录与模型访问分开。一个租户包含多个账号，一个账号属于一个租户。系统不提供通用多 IdP 注册表，也不提供应用内账号切换器。

| 组件 | 职责 |
|---|---|
| 企业 OIDC 服务 | 认证租户账号并签发 access token、refresh token 和 ID Token |
| `enterprise-account` | 执行 discovery、PKCE 登录、token 刷新、UserInfo 验证和安全账号状态发布 |
| `enterprise-model-gateway` | 使用 access token 换取网关凭据、投影聊天模型并使用平台目录模型生成图片 |
| `credentials-keyring` | 在 Windows Credential Manager、macOS Keychain 或 Linux Secret Service 中保存引用和记录 |
| `enterprise-auth-bundle` | 为 Web 与 Desktop 组合认证、账号 UI、网关访问和账号级存储 |
| Profile 启动器 | 在 Web Session 与 storage 配置求值前解析已保存的企业账号范围 |
| Desktop shell | 执行准入、打开系统浏览器、在账号范围变化时重启 Host，并在打包应用内嵌 OIDC issuer |

```text
System browser -> OIDC authorization endpoint -> 127.0.0.1 callback -> Desktop Host
Desktop Host -> OIDC discovery, token endpoint, UserInfo, and OS keyring
Desktop Host -> enterprise bootstrap and model-catalog -> pi-ai chat projection
Desktop Client <- safe account profile and notices
Web profile launcher -> OS keyring -> account scope -> account-scoped Session and storage
```

只有当已保存企业会话的 issuer 与 client ID 都和启动配置一致时，Web 才读取该会话。缺失、不匹配或不可用的会话都不能让 Web 选择另一个账号的存储；无法读取或格式错误的记录会阻止启动。Web 不发起 OIDC 登录，也不监听账号变更。

access token 授权 bootstrap 和平台 model-catalog 请求，网关 Key 授权模型请求。两个凭据不能互相替代。

-----

<a id="identity-and-tenant-rules"></a>
## 身份与租户规则

验证后的 OIDC `sub` claim 是全局业务用户 ID。服务必须为每个账号分配唯一的 `sub`，并且永远不得复用已删除或已停用账号的 `sub`。`tenant_id` claim 是独立且必填的值。租户 ID 标识数据分区，不是账号或用户。一个登录会话代表一个账号。用户需要使用其他账号时，必须先退出登录，再发起新的浏览器登录；产品不支持在运行中的工作区内切换账号。每个业务 API 都从已验证的 access token 推导当前用户和租户。请求体、查询参数或请求头选择的租户与 `tenant_id` 不一致时，API 必须拒绝该请求。

-----

<a id="oidc-client-contract"></a>
## OIDC 客户端约定

Desktop 是公共原生 OAuth 客户端。它使用 Authorization Code 与 PKCE、单次回调请求和系统浏览器会话。

| 设置 | 必需值 |
|---|---|
| Client ID | 默认 `dsh-desktop` |
| Client secret | 无 |
| 回调 host | 必须为 `127.0.0.1` |
| 回调路径 | 必须为 `/oauth/callback` |
| 回调端口 | 任意动态回环端口 |
| 授权 grant | `authorization_code` |
| 刷新 grant | `refresh_token` |
| PKCE | 仅 `S256` |
| 登录 scope | `openid profile email offline_access model_gateway` |
| Prompt | `select_account` |
| ID Token 与 access Token 签名 | `RS256` |

运行时接受带路径前缀的 issuer。discovery 地址为 `<issuer>/.well-known/openid-configuration`；例如，以 `/api` 结尾的 issuer 使用 `/api/.well-known/openid-configuration`。bootstrap 和模型网关 API 使用 issuer origin，但与 OIDC token 处理分开进行。

### 登录流程

1. Host 为一次登录尝试生成随机 `state`、`nonce`、PKCE verifier 和 S256 challenge。
2. Host 从当前 Web 服务器推导 `http://127.0.0.1:<port>/oauth/callback`，并在系统浏览器中打开授权 URL。
3. 授权服务认证租户账号，显示账号选择，并返回一个带原始 `state` 的短期 code。
4. Host 只在精确回环监听器上接受一个匹配的 `state` 和一个 `code`。
5. Host 使用 PKCE verifier 和原始 redirect URI，在公共客户端 token endpoint 交换 code。
6. Host 验证 ID Token 的签名、issuer、audience、nonce、`sub` 和 `tenant_id`。
7. Host 调用 UserInfo，并要求其中的 `sub` 和 `tenant_id` 与 ID Token 一致。
8. Host 把一条带版本的会话记录提交到 Keyring 并发出凭据变更事件；任何 token 或原始 claim 都不会进入 Client。

`prompt=select_account` 要求 IdP 在浏览器会话仍然有效时也提供账号选择。它不要求每次登录都输入密码。如果每次都必须完整认证，需要使用 `prompt=login` 等更严格的 prompt；当前 Desktop 发送的是 `select_account`。

### Token endpoint 与 UserInfo

授权码交换必须返回非空 access token、`token_type=Bearer`、正整数 `expires_in`、refresh token 和 ID Token。刷新请求发送 `grant_type=refresh_token`、`client_id` 和已轮换的 refresh token。刷新响应可以返回新的 refresh token 和 ID Token；省略 refresh token 时保留当前值，省略 ID Token 时保留已保存的公开身份。刷新响应包含 ID Token 时，其 `sub` 和 `tenant_id` 必须等于已保存身份，issuer 和 audience 也必须再次验证。UserInfo 返回当前资料，并且必须包含 `sub` 和 `tenant_id`。后端还可以返回 `name`、`preferred_username`、`email` 和 `picture`。授权服务的完整 endpoint、claim、轮换、吊销、持久化和后端验收约定由 [Java 后端协议](../.agents/notes/proposed/architecture/2026-11-18-enterprise-oidc-java-backend-protocol.zh.md) 管理。

-----

<a id="model-gateway-bootstrap-contract"></a>
## 模型网关凭据与目录

应用登录、网关凭据和模型能力使用独立请求。bootstrap 保持账号级，并返回网关连接和 Key。平台模型目录向每个已认证企业账号返回相同的模型能力目录。

```http
GET /api/v1/desktop/bootstrap
Authorization: Bearer <oidc-access-token>
Accept: application/json
```

成功 bootstrap 响应必须使用以下 envelope。`code` 必须为 `00000`，`sub` 和 `tenantId` 必须等于已认证账号，`baseUrl` 必须是以 `/v1` 结尾的 HTTP(S) URL，并且不能包含凭据、查询或 fragment。

```json
{
  "code": "00000",
  "message": "success",
  "data": {
    "sub": "global-user-id",
    "tenantId": "tenant-id",
    "modelGateway": {
      "baseUrl": "https://gateway.example.com/v1",
      "apiKey": "gateway-key",
      "expiresAt": "2026-12-01T00:00:00Z",
      "configVersion": "v1"
    }
  }
}
```

Key 必须由不含空白的可见 ASCII 字符组成。后端必须为自动续期返回非空 `expiresAt`；null 会被接受，但会禁用调度。响应不得包含 `renewable`。Host 通过凭据服务保存 Key。

平台目录使用第二个请求，并携带 OIDC access token。它不包含账号身份、租户身份或网关凭据。

```http
GET /api/v1/desktop/model-catalog
Authorization: Bearer <oidc-access-token>
Accept: application/json
```

```json
{
  "code": "00000",
  "message": "success",
  "data": {
    "modelCatalog": {
      "catalogVersion": "platform-model-catalog-v1",
      "models": [
        {
          "id": "chat-model",
          "name": "Chat Model",
          "selectableInChat": true,
          "capabilities": {
            "chat": true,
            "toolCalling": true,
            "reasoning": true,
            "imageGeneration": false,
            "videoGeneration": false
          },
          "inputModalities": ["text", "image"],
          "outputModalities": ["text"],
          "contextWindow": 131072,
          "maxOutputTokens": 32768,
          "reasoning": {
            "defaultEffort": "medium",
            "efforts": { "off": null, "low": "low", "medium": "medium", "high": "high" }
          }
        },
        {
          "id": "image-model",
          "name": "Image Model",
          "selectableInChat": false,
          "capabilities": {
            "chat": false,
            "toolCalling": false,
            "reasoning": false,
            "imageGeneration": true,
            "videoGeneration": false
          },
          "inputModalities": ["text", "image"],
          "outputModalities": ["image"]
        }
      ]
    }
  }
}
```

Host 保留完整目录，包括图片和视频生成模型。聊天路由只接收 `capabilities.chat` 与 `selectableInChat` 都为 true 的模型，并把它们的上下文窗口、输出 token 能力、输入模态和推理强度映射到 pi-ai 配置。仅包含生成模型的目录不会注册聊天路由。

### 图片生成

面向模型的 `generate_image` 工具默认选择目录中第一个 `capabilities.imageGeneration` 为 true 的模型；`model` 参数指定另一个图片模型时使用该模型。它使用账号网关 Key 把 `model`、`prompt` 和可选的供应商专用 `size` 发送到 `{modelGateway.baseUrl}/images/generations`。响应可以返回 `b64_json` 或 HTTPS `url`；Desktop 校验图片字节与大小，绝不把网关 Key 发送给结果 URL，拒绝重定向，并把每张结果保存为可用于重放的持久图片附件。

图片请求收到 HTTP 401 时刷新网关 Key 一次并重试一次。其他客户端错误保留为可见的图片生成失败。

### 图片编辑

面向模型的 `generate_image` 工具在提供可选 `sourcePosition` 参数时编辑会话图片。`sourcePosition` 从最近图片向前计数，因此 `1` 选择最近一张。Desktop 读取选定的持久附件，并把 `model`、`prompt`、可选的 `size` 和源图以 multipart 数据提交到 `{modelGateway.baseUrl}/images/edits`。编辑结果复用图片生成相同的响应校验、持久附件存储和网关 Key 单次刷新逻辑。

### 视频生成

面向模型的 `generate_video` 工具默认选择目录中第一个 `capabilities.videoGeneration` 为 true 的模型；`model` 参数指定另一个视频模型时使用该模型。它使用账号网关 Key 把 `model`、`prompt` 和可选的供应商 `size`、`seconds` 提交到 `{modelGateway.baseUrl}/videos`，轮询返回的 OpenAI Video 任务 `/videos/{id}`，状态为 `completed` 后下载 `/videos/{id}/content`。Desktop 校验 MP4 或 WebM 字节，把结果保存为账号级持久文件附件，并在工具结果中通过原生视频播放器展示。网关 Key 被拒绝时只刷新并重试一次；任务失败、输出无效、超时和调用方取消分别映射为稳定错误。

两个 endpoint 路径都以 API origin 为根。`/api` 等 issuer 路径会改变 OIDC discovery 和 token URL，但这些路径仍位于该 origin 的 `/api/v1/desktop/bootstrap` 和 `/api/v1/desktop/model-catalog`。OIDC access token 永不进入 pi-ai 模型请求，网关 Key 永不进入 OIDC 请求。网关 `/models` endpoint 只继续供旧版 Desktop 使用。

-----

<a id="token-and-key-lifecycle"></a>
## Token 与 Key 生命周期

Access Token、Refresh Token 和模型网关 Key 使用不同的刷新触发条件和失败行为。

| 凭据 | 刷新触发条件 | 终止行为 |
|---|---|---|
| OIDC access token | 剩余有效期达到 30 秒 | 所有并发调用方共享一个刷新请求 |
| OIDC refresh token | 后端以 `invalid_grant` 拒绝，或连续两次临时刷新失败 | 删除本地会话并让 Desktop 返回企业登录 |
| 模型网关 Key | 剩余有效期进入 1 小时续期窗口 | 重新执行 bootstrap；目录刷新保持独立 |

一次临时 OIDC 刷新失败会在 60 秒后安排一次自动重试。在该截止时间前，同一延迟刷新不会再次重试。第二次连续临时失败会删除本地会话并发出确定性过期事件。`invalid_grant` 会立即删除会话，不等待下一次重试。刷新使用 single-flight，轮换后的 token 通过一次凭据记录更新写入。

凭据变化、到达 Key 或目录截止时间，或请求发现已安装数据陈旧时，网关会刷新。bootstrap 或 model-catalog 遇到 access token 拒绝时，强制执行一次同源 OIDC 续期，并重试失败请求。目录临时失败时保留最后一次有效目录，同时成功的 bootstrap 仍可替换 Key。

在最后 1 小时窗口内执行的 bootstrap 返回与上一次成功 bootstrap 相同的 `expiresAt` 时，Key 续期暂停。目录刷新继续按计划执行。账号 UI 会显示本地化的非敏感 `model-gateway-refresh-paused` 通知。续期窗口外返回不同 `expiresAt` 不算停滞。`expiresAt=null` 也会阻止计划 Key 续期，但当前后端约定要求时间戳，并且 null 不产生该暂停通知。

`B0466` 或 HTTP 502 表示上游续期失败。Host 等待 60 秒并重试一次；第二次失败后停止后台重试循环，并保留已安装的路由。

模型流在产生任何输出前以 `AUTH` 失败时，Host 刷新网关配置，并请求对同一 Agent step 重试一次。产生输出后遇到 `AUTH` 时，Host 不重放请求。刷新失败时保留原始模型 `AUTH` 失败。

退出登录会先删除本地 refresh token，随后尝试后端吊销。吊销失败不会阻止本地退出。

-----

<a id="credential-storage-and-account-isolation"></a>
## 凭据存储与账号隔离

Keyring provider 在操作系统凭据管理器中把每个凭据引用保存为 `ref:<name>`，把每个插件记录保存为 `record:<scope>/<id>`。Windows 使用 Credential Manager，macOS 使用 Keychain，Linux 要求 Secret Service，并且不回退到非持久的 keyutils 存储。引用可以回退到启动环境变量；记录不使用该回退。空值会被拒绝。

Desktop bundle 会一次性导入已有的 version-1 `.credentials.yaml`。它验证每个条目，把所有引用和记录写入 Keyring，并且只在全部写入成功后删除明文文件。不支持的文件、未知顶层字段、无效记录或写入失败都会停止启动，而不是删除未验证的凭据材料。OIDC token、网关 Key、Cookie、PKCE verifier 和原始 claim 不得进入 Client 状态、持久化 Session 文本、日志或 URL。

Web 与 Desktop 使用共享的 `record:enterprise-account/session` Keyring 记录。匹配的 grant 产生账号范围 `SHA-256(issuer + NUL + userId)`。bundle 把 Session JSONL 文件放在 `$DSH_HOME/accounts/<scope>/sessions`，把 JSON 存储放在 `$DSH_HOME/accounts/<scope>/storages`。

在 Web 求值 profile 配置前，profile 启动器读取该已保存会话，并根据 `DSH_ENTERPRISE_ISSUER` 和 `DSH_ENTERPRISE_CLIENT_ID` 验证其 issuer 和 client ID。只有当 Web profile 实际加载企业 bundle、并且不存在显式范围时，启动器才设置 `DSH_ACCOUNT_SCOPE`。Web 没有登录页面和账号变更监听器；更改已保存账号后需要重启 Web。Desktop 登录后，账号范围变化时，Desktop 停止当前 Host，使用新的 `DSH_ACCOUNT_SCOPE` 启动替代 Host，并重新加载 Web 应用。Platform 浏览器偏好也按 origin 和稳定账号身份分区。

当前 bundle 不会为每个账号创建独立的完整 `DSH_HOME`。共享设置、插件状态、生成的 Office 输出、其他共享 home 路径和用户选择的 workspace 文件仍在账号级 Session 与 storage 根目录之外。要求客户账号之间具备完整本机隔离的部署，仍需补上这部分分区。

-----

<a id="desktop-admission-and-packaging"></a>
## Web 与 Desktop 准入与打包

随附的 `desktop` 和 `web` profile 包含 `dsh-base`、`dsh-web-app`、`dsh-enterprise-auth-bundle` 和 `dsh-merchant-report-bundle`。企业认证 bundle 禁用内置 DeepSeek 账号 UI、账号通知和账号模型路由；替换文件凭据 provider；添加企业账号 Remote contribution；挂载账号 UI；并连接模型网关。商户报表 bundle 添加已认证的报表中心，并要求设置 `DSH_MERCHANT_REPORT_API_BASE`。只有当已有 Web profile 的组合包列表与原先的 `dsh-base` 加 `dsh-web-app` 默认值完全一致时，app-boot 才会升级它。自定义 Web 组合包选择保持不变，需要显式安装所需的 bundle。

`DSH_ENTERPRISE_AUTH=1` 时，企业认证是唯一准入路径。该模式下，API Key 存在或稍后设置都不能让工作区进入。开发环境显式启用该模式。打包的非测试构建始终强制企业认证；打包构建缺少内嵌或启动环境中的 `DSH_ENTERPRISE_ISSUER` 时会快速失败。

在 Windows 或 macOS 打包时设置 `DSH_ENTERPRISE_ISSUER`，把 `dshEnterpriseIssuer` 内嵌到已安装应用。打包验证器接受不含用户信息、查询或 fragment 的 HTTPS URL 或回环 HTTP URL；它会保留非根 issuer 路径并移除末尾斜杠，非回环 HTTP 会被拒绝。

账号启动器在 Desktop 侧栏显示当前显示名和租户，每 30 秒轮询一次安全资料，并且只提供设置和当前账号退出登录。它会为账号加载、续期暂停和退出登录失败显示本地化通知。

-----

<a id="failure-and-recovery"></a>
## 失败与恢复

Host 先对失败分类，再向 Client 暴露。传输细节和响应体不会复制到公共账号状态。

| 条件 | 面向 Client 或操作结果 |
|---|---|
| 回调 `state` 无效或缺少 code | 以 HTTP 400 拒绝回调，不执行交换 |
| discovery 或 ID Token 验证失败 | 以 `protocol` 结束该次登录尝试 |
| 登录尝试超时 | 以 `expired` 结束该次登录尝试 |
| 用户取消或关闭尝试 | 以 `cancelled` 结束该次登录尝试 |
| Web 已保存会话的 issuer 或 client ID 不同 | 将 Web 视为未登录，并使用未分账号的 storage 根目录 |
| Web Keyring 读取或已保存会话解析失败 | 停止 Web 启动，不选择另一个账号的存储 |
| 一次临时 OIDC 刷新失败 | 保留本地会话，并在 60 秒后重试一次 |
| 连续两次临时 OIDC 刷新失败 | 删除本地会话并返回企业登录 |
| refresh 响应为 `invalid_grant` | 立即删除本地会话并返回企业登录 |
| bootstrap 或 model-catalog 返回 `AUTH` | 续期 OIDC access token 一次，并重试失败请求 |
| model-catalog 返回临时 `5xx` | 保留最后有效目录，并在下次目录刷新时重试 |
| bootstrap 返回 `A0312` | 报告缺少 `model_gateway` scope，不暴露响应体 |
| bootstrap 返回 `B0463` 或 HTTP 404 | 报告租户没有模型网关 |
| model-catalog 返回 `B0463` 或 HTTP 404 | 报告平台模型目录未开通 |
| bootstrap 返回 `B0462`、`B0471` 或 HTTP 403 | 报告租户模型服务已禁用 |
| bootstrap 返回 `B0476` 或 Key 已过期 | 报告网关 Key 已过期 |
| bootstrap 返回 `B0466` 或 HTTP 502 | 等待 60 秒后重试一次，然后停止重试循环 |
| 模型调用在输出前返回 `AUTH` | 刷新凭据并重试同一 Agent step 一次 |
| 模型调用在输出后返回 `AUTH` | 保留失败，不重放该 step |

即使远程吊销失败，退出登录和确定性会话过期也会删除模型网关 Key 和提供方路由。

-----

<a id="verification-status-and-remaining-work"></a>
## 验证状态与剩余工作

当前实现已有聚焦自动化覆盖：OIDC 请求构造、token 刷新与重试边界、同源凭据租约、bootstrap 验证、平台目录校验、能力投影、仅生成模型目录、图片与视频请求/响应校验、视频轮询和失败映射、生成 Key 重试、图片与文件附件持久化、独立目录刷新、保留目录回退、网关错误映射、1 小时续期、`expiresAt` 不变处理、模型 `AUTH` 恢复、账号 UI 通知、Keyring 写入、旧数据迁移、已保存会话验证和 Web 启动前账号范围解析。2026-11-24 的手动集成已跑通企业登录和 bootstrap，两个测试账号收到相同平台目录，验证了已配置的 `selectableInChat=false` 视频模型 `wan3.0-video`，并确认真实视频提交已进入网关额度校验，目录中不含账号或租户字段。2026-12-17，复用与 Desktop 相同隔离 `DSH_HOME` 和企业 issuer 的 Web 启动将 Session 与 storage 都解析到已保存的账号范围，并在不进行交互式 OIDC 登录的情况下达到就绪状态。

发布验收仍需要以下外部检查：

- 在真实 IdP 上证明 `prompt=select_account` 会显示账号选择，并允许 Desktop 退出登录后选择另一个账号。
- 针对已部署后端执行 refresh 轮换、复用 refresh token、吊销、`invalid_grant` 和 `B0466`。
- 验收 Windows 和 macOS 已安装构建，包括内嵌 issuer 和账号范围变化后的 Host 重启行为。
- 补齐打包时带路径或非回环 HTTP 测试 issuer 的缺口；部署要求完整本机账号隔离时，还需补齐完整账号级 `DSH_HOME` 分区。
- 在目标环境完成 Windows EV 签名，以及 macOS 签名、公证和已安装应用验收。

-----

<a id="further-exploration"></a>
## 进一步探索

- [企业账号](../packages/downstream/enterprise-account/README.zh.md) - package 配置、Remote 状态和 token 生命周期。
- [企业模型网关](../packages/downstream/enterprise-model-gateway/README.zh.md) - bootstrap 桥接、pi-ai 路由和图片/视频生成配置。
- [模型目录协议](../.agents/notes/implemented/architecture/2026-11-23-enterprise-model-catalog-protocol.zh.md) - 平台目录字段、生成元数据和 Java 后端约定。
- [企业认证 bundle](../packages/downstream/enterprise-auth-bundle/README.zh.md) - Web 与 Desktop profile 组合。
- [凭据 Keyring](../packages/downstream/credentials-keyring/README.zh.md) - 各平台凭据存储和旧数据迁移。
- [Java 后端协议](../.agents/notes/proposed/architecture/2026-11-18-enterprise-oidc-java-backend-protocol.zh.md) - 服务端 endpoint、token claim、持久化和错误响应。
- [Desktop 打包](../apps/desktop/packaging/README.zh.md) - 安装器配置和各平台发布流程。
- [Windows 签名](../apps/desktop/windows-signing/README.zh.md) - EV 硬件签名、时间戳和操作员恢复。

<a id="dev-note"></a>
## Dev Note

None.
