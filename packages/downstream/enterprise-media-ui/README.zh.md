---
description: "将企业生成的图片和视频渲染为持久 Conversation 内容。"
kind: "package-reference"
---

# @deepseek-ai/dsh-enterprise-media-ui

[English](README.md) | 中文

## 概述

将已完成的 `generate_image` 和 `generate_video` 调用渲染为专用 Tool 行和持久 Conversation 媒体。图片在大图预览中打开；视频使用认证流式地址、原生播放控件和重试反馈。下游插件还拥有 generated-media Conversation 节点及其图片与视频子 slot。

## 目录

- [使用此包](#use-this-package)
- [开发备注](#dev-note)
- [模型体验](#model-experience)
- [已知限制和后续工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用此包

在官方 Conversation 与 Tool UI 之后挂载本插件。它注册具名的 `generate_image` 与 `generate_video` Tool 视图、`generated-media` Chat 节点，以及生成图片与视频子 slot。视频地址是部署相对的 `/api/enterprise-media` 请求；下游媒体 Host 服务验证附件引用并流式返回字节。

<a id="dev-note"></a>
## 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>

<a id="model-experience"></a>
## 模型体验

无；本包渲染持久 Tool 结果，不增加提示词或请求内容。

#### KV Cache 影响

无；呈现变化不修改模型请求。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制和后续工作

- **生成图片拖动** — 生成图片卡片目前支持预览和重试，但不支持上游附件拖动操作。
