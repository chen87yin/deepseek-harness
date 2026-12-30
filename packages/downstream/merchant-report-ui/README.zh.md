---
description: "浏览商户报表样例，启用报表，选择单个店铺生成或定时生成，查看运行产物并将其加入对话。"
kind: "package-reference"
---

# @deepseek-ai/dsh-merchant-report-ui

[English](README.md) | 中文

## 概述

使用本 Client 插件发现商户报表样例、启用租户已使用的报表、选择单个店铺立即生成报表、配置循环报表、检查运行结果，并将产物作为文件引用加入当前对话。报表目录和运行记录集中在一个页面。认证与 API 访问由商户报表 Host 插件负责，循环任务由 Schedule Remote 负责。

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

将本 Client 插件与 `@deepseek-ai/dsh-merchant-report` 一同挂载。插件贡献“报表中心”侧栏入口和主面板，包含联动的报表与运行记录视图。页头分段式**创建报表**按钮可打开新对话草稿或定时配置工作区。报表视图按名称、说明和启用状态筛选，在目录旁固定展示详情面板，并对未启用报表禁用创建入口。每份已启用报表行和页头菜单都会用可读参数摘要打开对话创建，不展示原始 JSON。选择**定时生成**后，左侧只列出已启用报表，右侧配置单家店铺、Schema 参数、每天或每周执行周期、本机时区和实时摘要；保存会通过 `ctx.remote.schedule.create` 创建 `new_once` 任务，并在可用时打开自动化任务页面。生成工作区允许切换已启用报表并保留当前生成的输入；摘要会对未填项显示占位，提交成功后进入运行记录并选中新任务。运行记录按状态筛选，在选中的详情面板中展示提交时间、耗时和状态，只在进入页面或主动刷新时更新。已完成运行会为每个产物提供下载或加入对话操作，并支持带进度和逐项状态的**全部加入会话**。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

Client 报表页订阅由自身模型维护的目录、店铺和任务快照。目录与运行记录共用双栏工作区，窄屏时变为单栏导航；桌面端在可同时展示左右栏时会默认选中首份报表或首条运行，显式关闭后保留纯列表视图。纯 Schema 映射器渲染标量、枚举、布尔、日期和日期范围字段，未知节点回退为 JSON，并为需求列表与可读摘要提供数据；日期范围会校验不完整或起止颠倒。运行记录表每页请求 10 条，并格式化提交时间、耗时和状态。对话创建会把可读报表摘要写入新对话提示，不向用户展示原始 JSON Schema。定时报表面板在切换报表时保留执行周期选择，在对应控件下方校验时间与执行日，并构建包含精确报表、单一店铺和已校验参数的 `new_once` 任务指令，不会在运行记录中增加来源列。加入对话会先让 Host 将产物写入当前 Session 的 `.dsh/reports` 目录，再把返回路径作为文件引用插入该 Session 输入框，且不会离开运行详情。批量加入会按顺序处理尚未加入的产物，部分失败时保留已成功的引用并让失败项可重试。

</details>

<a id="further-exploration"></a>
## 延伸阅读

- [商户报表 Host](../merchant-report/README.zh.md) 负责 API 访问与响应校验。
- [商户报表 Bundle](../merchant-report-bundle/README.zh.md) 将两个插件作为同一 profile 层安装。
- [UI 基础组件](../../client/ui-primitives/README.zh.md) 提供共享控件和图标。

<a id="model-experience"></a>
## 模型体验

无。本插件不增加模型工具或模型可见上下文。

#### KV Cache 影响

无。报表目录和运行数据不进入模型请求。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- 可在此创建定时报表，但编辑、暂停、立即运行和删除仍由现有自动化任务页面负责。
- 此处的引导控件只覆盖每日和每周定时报表；高级调度规则仍在现有自动化任务页面提供。
- HTML 产物可以下载、在外部打开或作为文件引用加入对话，但应用不执行报表 HTML。
- 任务仅在进入页面或主动刷新后更新。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

无。

</details>
