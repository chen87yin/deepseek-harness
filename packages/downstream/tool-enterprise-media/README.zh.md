---
description: "为企业 Desktop Agent 提供图片生成与编辑、视频生成能力，使用平台目录模型、当前网关 Key 和持久会话附件。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-enterprise-media

[English](README.md) | 中文

## 概述

当已认证 Agent 需要生成图片、编辑会话中的图片或生成短视频时，将本包与企业模型网关一起使用。它选择平台目录中的生成模型，把结果保存为持久附件，并在当前会话中提供图片或视频。聊天模型选择与媒体生成保持分离。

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

当 Agent 需要图片生成、图片编辑或视频生成时，在企业模型网关之后挂载本包。

### 选择本包

当 `generate_image` 或 `generate_video` 应使用 `enterprise-model-gateway` 管理的平台目录和账号网关 Key 时选择本包。`generate_image` 未提供 `sourcePosition` 时生成新图片，提供时编辑会话图片。每个工具彼此独立；目录缺少对应能力模型时，以 `MEDIA_MODEL_UNAVAILABLE` 明确失败。

### 最小配置

```yaml
- id: tool-enterprise-media
  name: '@deepseek-ai/dsh-tool-enterprise-media'
```

本包不接受配置字段。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

Host 工具校验提示词、可选模型、可选供应商尺寸和视频时长。`generate_image` 生成新图片时调用 `enterpriseModelGateway.generateImage()`；提供 `sourcePosition` 时，它从派生会话消息读取所选图片，调用 `enterpriseModelGateway.editImage()`，并通过 `attachments.saveImages()` 保存两种输出。视频生成调用 `enterpriseModelGateway.generateVideo()`，等待异步网关任务完成，通过 `attachments.saveFile()` 保存 MP4 或 WebM，并输出持久文件块。元数据保留模型、提示词、任务事实和视频引用，以支持重放。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [企业模型网关](../enterprise-model-gateway/README.zh.md)——管理目录选择、网关凭据、生成请求、视频轮询和响应校验。
- [附件](../../attachment/attachment/README.zh.md)——管理持久图片校验与逐字节文件存储。
- [工具](../../core/tools/README.zh.md)——管理面向模型的 schema 校验与执行。

-----

<a id="model-experience"></a>
## 模型体验

### `generate_image` 工具

#### 模型看到什么

生成的 [`generate_image` schema](../../../docs/tool-catalog.zh.md#deepseek-aidsh-tool-enterprise-media)，随后是提示词、可选尺寸和每个结果的一个图片块。`sourcePosition` 选择要编辑的现有会话图片。

#### Token 影响

条件性：工具可见时，schema 消耗提示词 token。每次调用都会把参数和结果追加到模型历史；下一轮接受图片的请求会为返回图片消耗图片输入 token。

#### KV Cache 影响

工具调用之后只追加。新参数和图片可能使 Provider 从该位置开始失效前缀复用；刷新目录不会改写更早的消息。

### `generate_video` 工具

#### 模型看到什么

生成的 [`generate_video` schema](../../../docs/tool-catalog.zh.md#deepseek-aidsh-tool-enterprise-media)，随后是提示词、可选尺寸和时长，以及完成视频的一个持久文件块。面向模型的描述会把视频与动画请求交给本工具，包括点名目录模型或时长的请求，不再用视频生成不可用来回答。

#### Token 影响

条件性：工具可见时，schema 消耗提示词 token。每次调用都会把参数和结果追加到模型历史；视频字节保存在附件中，不作为视频模型输入发送。

#### KV Cache 影响

工具调用之后只追加。新参数和结果文本可能使 Provider 从该位置开始失效前缀复用；刷新目录不会改写更早的消息。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **图片编辑目前只支持提示词**——`generate_image` 在提供 `sourcePosition` 时发送一张选定的会话图片和文本指令；尚未开放蒙版与多图合成。
- **视频生成目前只支持文生视频**——支持提示词以及可选供应商尺寸和时长；源图生视频与视频编辑需要后续适配器。
- **生成可用性跟随平台目录**——目录缺少工具所需能力的模型时，以 `MEDIA_MODEL_UNAVAILABLE` 失败。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
