# Agent Note: Enterprise model catalog protocol for the Java backend

Status: implemented

[English](2026-11-23-enterprise-model-catalog-protocol.md) | 中文

## Problem

网关 `/models` 响应能标识模型，但不提供 DSH 所需的模型能力。它无法告知 Desktop 哪些模型支持聊天、工具、推理、图片生成或视频生成，也不提供聊天选择器可见性、上下文容量、输出 token 容量或推理强度映射。

模型目录必须包含 DSH 媒体工具使用的图片生成模型和视频生成模型，同时把它们排除在聊天模型选择器之外。这与模型网关凭据生命周期不同：目录变化必须能够在不轮换网关 Key 的情况下到达 Desktop。

模型目录属于平台级配置。每个活动企业账号读取相同的模型 ID 和能力元数据，目录响应不根据 `sub` 或 `tenant_id` 生成。

## Decision

企业 API 提供一个需认证的 endpoint，返回平台完整获准模型目录和目录版本。它不返回网关 URL、API Key、Key 过期信息、账号或租户信息。

每个模型描述能力、输入和输出模态、聊天选择器可见性、上下文窗口、最大输出 token，以及适用时的推理强度映射。Desktop 保留完整目录，并且只把聊天可选模型投影到当前 pi-ai 聊天路由。

现有 [bootstrap 流程](../../../../docs/enterprise-desktop-authentication.zh.md)保持不变，继续管理网关连接和 Key 生命周期。

## Endpoint

该 endpoint 是企业 API origin 上的 `GET` 请求。

```http
GET /api/v1/desktop/model-catalog
Authorization: Bearer <oidc-access-token>
Accept: application/json
```

请求没有查询参数或请求体。Java 服务按 [Java OIDC 资源服务器约定](../../proposed/architecture/2026-11-18-enterprise-oidc-java-backend-protocol.zh.md)验证 access token，并要求 `model_gateway` scope。

服务不得按 `sub` 或 `tenant_id` 过滤目录，响应也不得重复这些 claim。认证负责允许访问平台目录，不负责选择租户目录。

endpoint 必须返回 `Cache-Control: no-store` 和 `Pragma: no-cache`。

## Success response

成功响应使用现有企业 API envelope。

```json
{
  "code": "00000",
  "message": "success",
  "data": {
    "modelCatalog": {
      "catalogVersion": "platform-model-catalog-v1",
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

| 字段 | 必填 | 类型 | 规则 |
|---|---|---|---|
| `code` | 是 | string | 成功时为 `00000` |
| `message` | 是 | string | 不含敏感信息的人类可读状态 |
| `data.modelCatalog.catalogVersion` | 是 | string | 目录或模型元数据变化时改变的非空不透明版本 |
| `data.modelCatalog.models` | 是 | array | 有序、唯一、非空，包含 1 到 1000 个模型 |
| `models[].id` | 是 | string | 平台网关接受的确切模型 ID |
| `models[].name` | 否 | string | 显示名；省略时 Desktop 显示 id |
| `models[].selectableInChat` | 是 | boolean | 当前聊天模型选择器是否可以显示该模型 |
| `models[].capabilities` | 是 | object | 必填布尔标志：`chat`、`toolCalling`、`reasoning`、`imageGeneration` 和 `videoGeneration` |
| `models[].inputModalities` | 是 | string[] | `text`、`image`、`audio` 和 `video` 的唯一非空子集 |
| `models[].outputModalities` | 是 | string[] | `text`、`image`、`audio` 和 `video` 的唯一非空子集 |
| `models[].contextWindow` | `capabilities.chat` 为 true 时 | integer | 正整数，最大请求与响应上下文 |
| `models[].maxOutputTokens` | `capabilities.chat` 为 true 时 | integer | 正整数，最大输出 token 能力 |
| `models[].reasoning` | `capabilities.reasoning` 为 true 时 | object | 默认强度和可选项到 wire 值的映射 |
| `models[].reasoning.defaultEffort` | 存在 `reasoning` 时 | string | `reasoning.efforts` 中的一个键 |
| `models[].reasoning.efforts` | 存在 `reasoning` 时 | object | 至少一个强度；每个值是对应 wire 拼写，或用 `null` 表示省略 |

响应不得包含 `sub`、`tenantId`、其他账号或租户身份、`baseUrl`、`apiKey` 或 `expiresAt`。

Desktop 在认证平台响应后接受目录；它不把目录条目与账号或租户关联。

## Model policy

Java 后端必须根据明确的部署 allowlist 或可信模型能力元数据，选择一个平台级目录。它不得按显示名称关键词分类模型，也不得根据调用方 `sub` 或 `tenant_id` 生成目录。

目录中的每个模型必须可供每个能取得网关凭据的活动企业账号使用。只向部分客户开通的模型不进入该平台目录。

目录必须包含 DSH 当前或计划通过生成功能提供的图片生成和视频生成模型。后端可以省略 DSH 当前或计划中没有适配器的模型，例如无关的嵌入、重排、审核或 OCR 模型。

`selectableInChat` 与 `capabilities.chat` 相互独立。当前模型选择器只在两个值都为 true 时显示模型。Desktop 只从该交集注册聊天路由。`generate_image`（包括会话图片编辑）按 `imageGeneration` 选择模型；`generate_video` 按 `videoGeneration` 选择模型。

`inputModalities` 和 `outputModalities` 描述模型本身。视觉聊天模型可以声明图片输入和文本输出；图片生成模型可以声明文本或图片输入以及图片输出；视频生成模型可以声明图片输入和视频输出。

reasoning 块描述模型可选推理强度。当前 pi-ai 路由直接使用强度键和 wire 拼写；没有推理能力的模型省略该块，并把 `capabilities.reasoning` 设为 false。

Java 服务必须保留预期平台显示顺序。Desktop 在重复校验后使用响应顺序。

平台没有供 DSH 使用的模型时，返回现有“未开通”业务失败，而不是返回成功空列表。

## Catalog lifecycle

endpoint 返回平台完整有效目录。它不签发或轮换模型网关 Key，内容也不随账号或租户变化。

模型新增、删除、重排，或显示元数据、能力、模态、上下容量、输出容量、推理强度变化时，后端必须改变 `catalogVersion`。

Desktop 可以独立于凭据刷新目录。`catalogVersion` 未变化的目录响应可以复用先前已校验目录。

## Failure responses

业务失败使用非 2xx HTTP 状态，以及包含非敏感 `code` 和 `message` 的 JSON body。Desktop 按下表映射恢复动作。

| HTTP 状态 | Code | 含义 | Desktop 动作 |
|---|---|---|---|
| `401` | 任意 | access token 缺失、无效或过期 | 续期 OIDC access token 一次，再重试一次 |
| `403` | `A0312` | access token 缺少 `model_gateway` scope | 报告 scope 失败，不暴露响应体 |
| `404` | `B0463` | 平台模型目录未开通 | 报告未开通 |
| `5xx` | 任意 | 目录临时不可用 | 保留最后有效目录，并在下次计划刷新时重试 |

错误 body 不得包含 access token、网关 Key、密码、上游响应体、堆栈或原始 claim。

## Client behavior

认证后启动、账号凭据变化，以及到达目录刷新计划时，Desktop 调用该 endpoint。

Desktop 继续通过保持不变的 bootstrap 响应获取网关凭据，并应用现有 Key 续期行为。目录请求不签发或轮换 Key。

网关校验完整平台目录并在 Host 状态中保留。同一服务使用支持图片的条目生成图片，并使用支持视频的条目生成视频。它不通过 `sub` 或 `tenantId` 关联目录与 bootstrap。

对于聊天 pi-ai 路由，Desktop 只投影 `capabilities.chat` 与 `selectableInChat` 都为 true 的模型。它把 `contextWindow`、`maxOutputTokens`、输入模态和 `reasoning.efforts` 映射到模型配置。任一 chat 值为 false 的模型绝不会出现在聊天模型选择器中。

没有聊天可选模型时，Desktop 删除聊天提供方路由。仅包含图片或视频生成模型的目录仍然有效，并可供媒体工具使用；它不会发布空聊天提供方。

响应验证后，Desktop 原子替换聊天路由。它记录 `catalogVersion` 变化，但绝不记录凭据。

网关在 `catalogRefreshIntervalMs` 后刷新目录，默认值为 1 小时。目录临时失败时保留最后一次有效目录，凭据仍会刷新。目录版本变化时记录版本变化并替换聊天投影。

## Compatibility with legacy model discovery

新 endpoint 是权威目录接口。`v1` 由 URL 路径固定。

现有 Desktop 版本继续使用 `/api/v1/desktop/bootstrap` 和网关 `/models` endpoint。后端必须保持该流程不变。

新 Desktop 客户端继续从 `/api/v1/desktop/bootstrap` 获取账号的 `baseUrl`、`apiKey`、`expiresAt` 和现有 `configVersion`，随后调用平台级 `model-catalog` 获取权威模型目录和 `catalogVersion`。图片生成使用 `/images/generations`；视频生成使用 OpenAI Video 任务接口 `/videos`、`/videos/{id}` 和 `/videos/{id}/content`。Desktop 不为配置调用网关 `/models` endpoint。

bootstrap 响应 schema 保持不变。新 Desktop 把其中 `configVersion` 作为兼容元数据，并使用该 endpoint 的 `catalogVersion` 跟踪模型目录变化。

旧网关 `/models` endpoint 继续供旧客户端和 Desktop 配置流程之外的诊断使用。

## Alternatives considered

- **保留网关 `/models` 列表并在 Desktop 推断聊天可见性。** endpoint 缺少能力元数据和聊天选择器策略，按名称推断会让新模型默认可见。
- **只返回聊天模型，省略图片和视频生成模型。** 这会阻止后续生成功能复用同一个平台获准目录。
- **在新 endpoint 中合并目录数据和网关凭据，或修改 bootstrap。** 这会把模型元数据变化耦合到 Key 轮换，并改变旧客户端已使用的响应。bootstrap 保持不变。
- **新增凭据 endpoint。** 现有 bootstrap 已拥有所需凭据约定，第二个凭据 endpoint 会增加迁移和 Key 一致性风险，却没有新增能力。
- **返回租户级模型目录。** 这会为每个租户复制平台目录，并使模型 ID 和能力在不同客户间漂移。凭据保持账号级，模型能力保持平台级。
- **分别返回聊天、图片和视频目录。** 分离目录会重复身份、版本和能力元数据，并使跨能力模型含义不清。
- **只使用 `selectableInChat`，不提供能力标志。** 单个可见性标志无法路由工具、推理、图片生成或视频生成。

## Verification

- 网关的正式测试覆盖目录解析、能力校验、重复 ID、聊天投影、仅图片目录、图片请求与响应校验、图片附件存储、图片 Key 重试、独立目录刷新、保留目录回退、OIDC 续期和账号清理。
- 2026-11-24，两个企业测试账号从已部署 endpoint 收到相同的 `catalogVersion` 和模型目录。响应包含两个聊天模型和一个图片生成模型，不包含账号或租户身份，也不包含网关凭据字段。
- `/api/v1/desktop/bootstrap` 保持现有 schema，并继续返回网关凭据。
- Desktop 只在聊天路由中注册聊天可选模型，通过目录和网关 Key 生成图片与视频并把结果保存为附件，并且不为配置调用网关 `/models` endpoint。

## Consequences

Java 后端成为平台级模型资格和能力元数据的事实来源。元数据缺失或错误可能隐藏有效模型、显示不可用聊天模型，或把图片请求或未来视频请求路由到错误模型。

目录由平台共享，因此对一个客户不可用的模型不得列入。租户级模型可用性需要单独的产品决策和协议。

图片生成使用 OpenAI 兼容的 `POST /images/generations` 请求，并接受 base64 或 HTTPS URL 结果。视频生成提交 `POST /videos`，轮询 `GET /videos/{id}`，再下载 `GET /videos/{id}/content`，并只接受经过校验的 MP4 或 WebM 输出。

新流程使用账号级 bootstrap 和平台级 `model-catalog` 两个请求。Desktop 必须容忍凭据与目录的独立刷新时序，并且不期望目录响应包含身份字段。
