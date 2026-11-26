---
description: "通过支持字节范围的认证连接流式返回持久企业生成视频，不使用 base64 传输。"
kind: "package-reference"
---

# @deepseek-ai/dsh-enterprise-media

[English](README.md) | 中文

## 概述

在已认证的 Web 或 Desktop 客户端中提供生成视频附件。它通过 Connection Fetch 路由直接返回文件字节，支持浏览器字节范围请求，并避免把完整视频装载为 base64 字符串。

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

在企业 Desktop profile 中，于附件提供方和 Connection 服务之后挂载本包。

### 最小配置

```yaml
- id: enterprise-media
  name: '@deepseek-ai/dsh-enterprise-media'
  config:
    maxBytes: 536870912
```

`maxBytes` 是该路由接受的最大完整生成视频大小。路由返回流式响应，不分配请求大小的 base64 字符串。

### 路由

客户端使用认证 URL `/api/enterprise-media?id=...&name=...&bytes=...&mediaType=...`。路由接受 `GET` 和 `HEAD`；`GET` 支持一个 `bytes=start-end` 或 `bytes=start-` 范围，并返回 `206 Partial Content`。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

Host 服务注入 `ctx.attachments`，并注册一个精确的 `ctx.connection.fetch` 路由。它先校验附件 id、媒体元数据、字节数和请求范围，再读取文件。响应体从 `AttachmentStore.readFileStream()` 获取有界分块并写入 `ReadableStream`；它绝不收集全部分块，也不把视频转换成 base64。HEAD 只返回元数据。路由通过 Connection 准入仅允许 owner。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [企业媒体工具](../tool-enterprise-media/README.zh.md)——生成并保存图片与视频。
- [附件](../../attachment/attachment/README.zh.md)——管理持久逐字节文件存储和有界读取。
- [Connection](../../client/connection/README.zh.md)——管理认证 Fetch 路由和浏览器 Peer。

-----

<a id="model-experience"></a>
## 模型体验

### 生成视频路由

#### 模型看到什么

无。`/api/enterprise-media` 路由只把已经生成的附件提供给浏览器，不贡献提示词 section 或工具 schema。

#### Token 影响

无；视频字节不会加入模型请求。

#### KV Cache 影响

无；它既不组装也不修改模型请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **owner 路由**——精确 Connection 路由允许 owner Peer。需要在当前部署模型之外暴露该路由时，应补充每 Session 的附件授权或短期不透明 token。
- **单一字节范围**——路由支持一个正向字节范围；多范围和仅后缀范围尚未实现。
- **Provider 要求**——挂载的附件提供方必须实现带校验的流式文件读取。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
