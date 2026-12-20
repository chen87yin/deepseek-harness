# Agent Note: Enterprise model gateway configuration protocol for the Java backend

Status: rejected — credentials and model catalog were combined in one response.

[English](2026-11-20-enterprise-model-gateway-config-protocol.md) | 中文

该提议已由保持不变的 [bootstrap 凭据流程](../../../../docs/enterprise-desktop-authentication.zh.md)和独立[模型目录](../../implemented/architecture/2026-11-23-enterprise-model-catalog-protocol.zh.md)约定取代。

## Problem

当前 Desktop 从 `/api/v1/desktop/bootstrap` 获取企业网关地址和 Key，然后直接调用网关的 `/models` endpoint。该 endpoint 可能返回聊天、图片生成、视频生成、嵌入、重排、语音以及其他具有不同能力的模型。

网关模型列表只披露 id 和可选 name，不能区分聊天可选模型和仅生成模型，也不提供模型页面和模型选择器所需的元数据。

Java 后端已经管理租户开通、网关凭据和模型资格。它应返回带能力元数据的完整获准模型目录，并标记哪些模型属于聊天选择器。图片和视频生成模型即使不进入聊天模型列表，也必须保留在该目录中，供后续生成功能使用。

## Proposal

新增一个需认证的企业 API endpoint，用于获取 Desktop 模型网关配置。该 endpoint 返回网关地址、短期 Key、生命周期元数据、配置版本，以及 DSH 获准使用的完整有序模型目录。

每个模型声明输入和输出模态、聊天、工具调用、推理、图片生成和视频生成能力、聊天选择器可见性、上下文窗口、最大输出 token，以及适用时的推理强度映射。Desktop 只把聊天可选模型投影到当前 pi-ai 聊天路由，同时保留完整目录供当前和未来能力适配器使用。它不再为正常配置调用网关的 `/models` endpoint。

迁移期间，现有 bootstrap endpoint 和网关模型发现保持可用，直到所有受支持 Desktop 版本都使用新 endpoint。

## Endpoint

该 endpoint 是企业 API origin 上的 `GET` 请求，不在模型网关的 `/v1` 路径下。

```http
GET /api/v1/desktop/model-gateway-config
Authorization: Bearer <oidc-access-token>
Accept: application/json
```

请求没有查询参数或请求体。Java 服务按 [Java OIDC 资源服务器约定](../../proposed/architecture/2026-11-18-enterprise-oidc-java-backend-protocol.zh.md)验证 access token，从 `sub` 推导账号，从 `tenant_id` 推导租户，并要求 `model_gateway` scope。

endpoint 必须返回 `Cache-Control: no-store` 和 `Pragma: no-cache`。

## Success response

成功响应使用现有企业 API envelope。

```json
{
  "code": "00000",
  "message": "success",
  "data": {
    "sub": "990000000000000003",
    "tenantId": "2123641413135507457",
    "modelGateway": {
      "baseUrl": "https://gateway.example.com/v1",
      "apiKey": "gateway-key",
      "expiresAt": "2026-11-29T16:00:00Z",
      "renewable": true,
      "configVersion": "tenant-model-policy-v1",
      "models": [
        {
          "id": "deepseek-v4-flash",
          "name": "DeepSeek V4 Flash",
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
            "efforts": {
              "off": null,
              "low": "low",
              "medium": "medium",
              "high": "high"
            }
          }
        },
        {
          "id": "image-generation-model",
          "name": "Image Generation Model",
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
        },
        {
          "id": "video-generation-model",
          "name": "Video Generation Model",
          "selectableInChat": false,
          "capabilities": {
            "chat": false,
            "toolCalling": false,
            "reasoning": false,
            "imageGeneration": false,
            "videoGeneration": true
          },
          "inputModalities": ["text", "image"],
          "outputModalities": ["video"]
        }
      ]
    }
  }
}
```

`baseUrl`、`apiKey`、`expiresAt`、`renewable`、`configVersion` 和 `models` 保留在 `data.modelGateway` 下，因为它们共同组成一个提供方配置。`sub` 和 `tenantId` 保留在该对象外，因为它们是授权事实。endpoint 不得把连接凭据拆分到独立顶层字段或第二个响应。

| 字段 | 必填 | 类型 | 规则 |
|---|---|---|---|
| `code` | 是 | string | 成功时为 `00000` |
| `message` | 是 | string | 不含敏感信息的人类可读状态 |
| `data.sub` | 是 | string | 必须等于已认证 access token 的 `sub` |
| `data.tenantId` | 是 | string | 必须等于已认证 access token 的 `tenant_id` |
| `data.modelGateway.baseUrl` | 是 | string | 以 `/v1` 结尾的 HTTP(S) URL，不含凭据、查询或 fragment |
| `data.modelGateway.apiKey` | 是 | string | 非空可见 ASCII，不含空白 |
| `data.modelGateway.expiresAt` | 是 | string | 带时区的 RFC 3339 时间戳，通常使用 UTC `Z` |
| `data.modelGateway.renewable` | 是 | boolean | 后续调用能否签发更晚过期时间的 Key |
| `data.modelGateway.configVersion` | 是 | string | 有效模型配置变化时改变的非空不透明版本 |
| `data.modelGateway.models` | 是 | array | 有序、唯一、非空，包含 1 到 1000 个网关模型 ID |
| `models[].id` | 是 | string | 返回的网关 `baseUrl` 接受的确切模型 ID |
| `models[].name` | 否 | string | 显示名；省略时 Desktop 显示 id |
| `models[].selectableInChat` | 是 | boolean | 当前聊天模型选择器是否可以显示该模型 |
| `models[].capabilities` | 是 | object | `chat`、`toolCalling`、`reasoning`、`imageGeneration` 和 `videoGeneration` 能力标志 |
| `models[].inputModalities` | 是 | string[] | `text`、`image`、`audio` 和 `video` 的唯一非空子集 |
| `models[].outputModalities` | 是 | string[] | `text`、`image`、`audio` 和 `video` 的唯一非空子集 |
| `models[].contextWindow` | `capabilities.chat` 为 true 时 | integer | 正整数，最大请求与响应上下文 |
| `models[].maxOutputTokens` | `capabilities.chat` 为 true 时 | integer | 正整数，最大输出 token 能力 |
| `models[].reasoning` | `capabilities.reasoning` 为 true 时 | object | 默认强度和可选项到 wire 值的映射 |
| `models[].reasoning.defaultEffort` | 存在 `reasoning` 时 | string | `reasoning.efforts` 中的一个键 |
| `models[].reasoning.efforts` | 存在 `reasoning` 时 | object | 至少一个强度；每个值是对应 wire 拼写，或用 `null` 表示省略 |

Desktop 必须把 `sub` 和 `tenantId` 与已认证身份比对，并在存储网关 Key 或替换提供方路由前拒绝不匹配响应。

`apiKey` 属于 Desktop Host。它不得进入 renderer、Session 历史、日志、遥测或 URL。

## Model visibility policy

Java 后端必须根据明确的租户或部署 allowlist，或可信模型能力元数据，选择模型目录。它不得按显示名称关键词分类模型。

目录必须包含 DSH 将通过后续生成功能提供的图片生成和视频生成模型。后端可以省略 DSH 当前或计划中没有适配器的模型，例如无关的嵌入、重排、审核或 OCR 模型。

`selectableInChat` 与 `capabilities.chat` 相互独立。当前模型选择器只在两个值都为 true 时显示模型。Desktop 只从该交集注册聊天路由，但保留完整目录，使后续图片和视频生成功能可以按 `imageGeneration` 或 `videoGeneration` 选择模型。

`inputModalities` 和 `outputModalities` 描述模型本身。视觉聊天模型可以声明图片输入和文本输出；图片生成模型可以声明文本或图片输入以及图片输出；视频生成模型可以声明图片输入和视频输出。

reasoning 块描述模型可选推理强度。当前 pi-ai 路由直接使用强度键和 wire 拼写；没有推理能力的模型省略该块，并把 `capabilities.reasoning` 设为 false。

Java 服务必须保留预期目录顺序。Desktop 在重复校验后使用响应顺序。

账号已开通网关但没有供 DSH 使用的模型时，返回现有“未开通”业务失败，而不是返回成功空列表。

## Key lifecycle

endpoint 返回当前可用网关 Key 及其精确过期时间。调用不得返回已经过期的 Key。

当前 Key 仍有效且未进入续期窗口时，重复调用可以返回同一 Key。需要续期时，Java 服务原子地签发或激活替代 Key，并返回更晚的 `expiresAt`。

Desktop 默认在 `expiresAt` 前 1 小时刷新。并发 Desktop 刷新共享一个请求，因此 Java 服务仍应串行化同一账号的替代操作，绝不能返回两个不兼容的活动 Key。

`renewable=false` 表示 Key 受租户或部署截止时间限制。Desktop 保存 Key，停止自动续期，并显示非敏感暂停通知。

有效模型列表、显示元数据、网关 URL 或模型资格策略变化时，后端必须改变 `configVersion`。仅轮换 Key 不要求产生可见模型变化。

## Failure responses

业务失败使用非 2xx HTTP 状态，以及包含非敏感 `code` 和 `message` 的 JSON body。Desktop 按下表映射恢复动作。

| HTTP 状态 | Code | 含义 | Desktop 动作 |
|---|---|---|---|
| `401` | 任意 | access token 缺失、无效或过期 | 续期 OIDC access token 一次，再重试一次 |
| `403` | `A0312` | access token 缺少 `model_gateway` scope | 报告 scope 失败，不暴露响应体 |
| `403` | `B0471` | 账号或租户模型服务已禁用 | 报告服务已禁用 |
| `404` | `B0463` | 网关或合格模型列表未开通 | 报告未开通 |
| `409` | `B0475` | 企业租户已过期 | 退出企业账号登录 |
| `409` | `B0476` | 签发的 Key 已过期 | 重试一次配置请求 |
| `409` | `B0462` | 模型网关已禁用 | 报告网关已禁用 |
| `502` | `B0466` | 上游 Key 续期失败 | 等待 60 秒，重试一次，然后停止重试循环 |

错误 body 不得包含 access token、网关 Key、密码、上游响应体、堆栈或原始 claim。

## Client behavior

认证后启动、账号凭据变化、已安装路由陈旧且请求发生前，以及到达配置的续期截止时间时，Desktop 调用该 endpoint。

目标实现把 `apiKey` 存入账号级凭据记录，并在 Host 状态中保留经过校验的完整模型目录，供当前和未来能力适配器使用。

对于聊天 pi-ai 路由，Desktop 只投影 `capabilities.chat` 与 `selectableInChat` 都为 true 的模型。它把 `contextWindow`、`maxOutputTokens`、输入模态和 `reasoning.efforts` 映射到模型配置。任一 chat 值为 false 的模型绝不会出现在聊天模型选择器中。

没有聊天可选模型时，Desktop 删除聊天提供方路由。仅包含图片或视频生成模型的目录仍然有效，并可供其未来适配器使用；它不会发布空聊天提供方。

响应验证后，Desktop 必须原子替换聊天路由。它记录 `configVersion` 变化，但绝不记录 Key。

## Compatibility with bootstrap

新 endpoint 是权威配置接口。`v1` 由 URL 路径固定。

现有 Desktop 版本继续使用 `/api/v1/desktop/bootstrap`，随后调用网关 `/models` endpoint。在最低受支持 Desktop 版本使用 `model-gateway-config` 前，后端必须保持该旧响应不变。

旧 bootstrap 和新配置 endpoint 必须读取同一账号配置服务，并返回相同的活动网关 URL、Key、过期时间、续期状态和配置版本。调用任一 endpoint 都不得创建第二个不兼容的 Key family。

新 Desktop 客户端只调用 `model-gateway-config`；它不调用 bootstrap，也不为配置调用网关 `/models` endpoint。

最低受支持 Desktop 版本使用新 endpoint 后，后端可以移除 bootstrap。重叠期间，bootstrap 可以返回 `Deprecation: true`、已承诺迁移日期时的 `Sunset`，以及 `Link: </api/v1/desktop/model-gateway-config>; rel="successor-version"`。

新 endpoint 使用与 bootstrap 相同的 `model_gateway` scope 和 access-token audience。它不签发第二个认证会话，也不把 OIDC access token 变成模型凭据。

## Alternatives considered

- **在 Desktop 中过滤聊天模型 ID，并省略图片和视频模型。** 这会阻止后续生成功能复用同一权威目录，并在每个客户端重复模型策略。
- **按模型名称前缀或关键词过滤。** 图片和视频名称不是稳定的协议词汇，这会默认暴露新模型系列，并误分类重命名的聊天模型。
- **信任网关 `/models` 响应包含足够元数据。** 当前网关目录服务多种模型任务，其 OpenAI 兼容响应不提供本对话所需的能力元数据。
- **为聊天、图片和视频模型分别返回 endpoint。** 分离 endpoint 会重复凭据、版本和刷新行为，并使跨能力模型难以一致描述。
- **只返回聊天 allowlist，以后再补生成元数据。** 这会强制第二次协议迁移，并使首版无法保留后续图片和视频模型。

## Acceptance criteria

- 未认证请求、缺少 `model_gateway` 的 token、停用账号和停用租户返回已定义失败，且不暴露凭据。
- 有效请求返回有效网关 URL、非空 Key、未来过期时间、续期标志、配置版本和 1 到 1000 个带完整能力元数据的唯一模型。
- 响应包含批准使用的图片生成和视频生成模型，其 `selectableInChat=false`；聊天模型的聊天选择器可见性必须显式声明。
- 聊天能力模型包含正整数 `contextWindow` 和 `maxOutputTokens`；推理模型包含默认强度和有效的强度到 wire 值映射。
- 重复请求返回当前有效 Key；并发调用下续期是原子的。
- 有效模型列表变化时，`configVersion` 改变。
- 兼容期内，旧 bootstrap 和新 endpoint 返回相同的当前 Key 和配置版本。
- 响应头禁止缓存，日志和错误中不含原始 Key 或 access token。
- 使用该 endpoint 的 Desktop 实现只在聊天路由中注册聊天可选模型，保留完整目录，并且不再为配置调用网关 `/models` endpoint。
- 成功轮换 Key 时替换旧 Key，且两个 Key 都不暴露给 renderer。

## Risks

Java 后端成为模型资格的事实来源。缺失 allowlist 条目会隐藏有效模型，因此操作员需要可审计的租户配置和更新流程。

在 JSON 响应中返回 Key 要求 TLS、no-store 缓存、严格日志脱敏，以及仅 Host 可见的 Desktop 凭据存储。

如果继续支持旧 Desktop 版本，后端必须同时维护 bootstrap 加 `/models` 流程和新配置 endpoint，直到兼容窗口关闭。

该 endpoint 声明能力元数据，但尚未定义生成请求或响应协议。在适配器完成规范前，图片和视频模型只作为目录条目保留。

后端把不适合的模型标记为聊天可选仍会破坏 agent turn。因此必须依据真实网关行为审查能力元数据和选择器可见性。
