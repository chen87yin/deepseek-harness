---
description: "十禾经智 harness 在侧栏和空白首页使用的产品品牌图形。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-brand-official

[English](README.md) | 中文

## 概述

本包在 Web 与 Desktop 侧栏中提供十禾经智 harness 的产品标志和中文简称，并在空白首页标题前显示产品标志。图形分别提供浅色与深色版本，且不再依赖客户端构建 profile。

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

随产品提供的 Web 与 Desktop 组合默认挂载本插件。本包填充侧栏标志、侧栏名称和空白首页品牌标志。完整产品名由 Desktop 外壳、语言文案、打包配置和窗口标题共同管理。

### 资产选择

浅色表面使用 `shihe-mark-light.svg`，深色表面使用 `shihe-mark-dark.svg`。两项资产都随包发布，并通过 Client asset 路由加载。侧栏通过本包的 `brand` 语言命名空间显示简称“十禾经智”；完整名称“十禾经智 harness”显示在登录页和原生应用信息中。

### 替换品牌

使用其他品牌身份的部署可以不组合本包，改为组合占据相同 slot 的另一个包。品牌图形不经运行时配置替换。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

侧栏标志和名称作为一组声明感知的注册安装。嵌套的 `ctx.slots.inject()` 等待侧栏声明，两者共同撤回，并可在 HMR 后恢复。首页标志使用独立的声明感知注册。所有注册在每种 Client 构建 profile 中都会激活，因此本地开发包与发布包共享同一品牌身份。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [ui-sidebar](../ui-sidebar/README.zh.md)——声明侧栏标志和名称 slot。
- [ui-conversation](../ui-conversation/README.zh.md)——声明空白首页品牌标志 slot。
- [Web 客户端架构](../../../docs/subsystems/web-client.zh.md)——浏览器插件加载与 slot 注册。

-----

<a id="model-experience"></a>
## 模型体验

无，因为本包只贡献浏览器呈现；这里没有任何内容进入模型请求。

#### KV Cache 影响

无；本包既不组装也不发送提供方请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **提供的 SVG 中包含嵌入位图**——适合当前 UI 尺寸，但印刷和高倍缩放仍需要纯矢量母版。
- **浏览器标题独立**——`DSH_CLIENT_TITLE` 在构建时选择标题文本，而非通过 UI slot。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
