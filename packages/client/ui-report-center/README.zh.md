---
description: "浏览商户报表样例，管理租户已使用报表，立即生成报表并查看可下载的运行产物。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-report-center

[English](README.md) | 中文

## 概述

使用本 Client 插件发现商户报表样例，查看租户已使用的报表，立即生成报表并检查运行结果。报表目录和运行记录集中在一个页面。认证与 API 访问由商户报表 Host 插件负责。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

将本 Client 插件与 `@deepseek-ai/dsh-merchant-report` 一同挂载。插件贡献“报表中心”侧栏入口和主面板。选择报表后可查看详情、切换租户共享的已使用状态或打开生成表单。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

Client 报表页订阅由自身模型维护的目录、店铺和任务快照。纯 Schema 映射器渲染常用标量和日期范围字段，未知节点回退为 JSON。报表详情和运行详情共用列表/详情布局，窄屏时变为单栏导航。

</details>

<a id="further-exploration"></a>
## 延伸阅读

- [商户报表 Host](../../downstream/merchant-report/README.zh.md) 负责 API 访问与响应校验。
- [商户报表 Bundle](../../downstream/merchant-report-bundle/README.zh.md) 将两个插件作为同一 profile 层安装。
- [UI 基础组件](../ui-primitives/README.zh.md) 提供共享控件和图标。

<a id="model-experience"></a>
## 模型体验

无。本插件不增加模型工具或模型可见上下文。

#### KV Cache 影响

无。报表目录和运行数据不进入模型请求。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- 不包含定时报表管理。
- HTML 产物仅下载或在外部打开，应用不执行报表 HTML。
- 任务仅在进入页面或主动刷新后更新。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

无。

</details>
