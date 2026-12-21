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

将本 Client 插件与 `@deepseek-ai/dsh-merchant-report` 一同挂载。插件贡献“报表中心”侧栏入口和主面板。选择报表后可查看详情、切换租户共享的启用状态、打开单店铺生成表单或将产物加入当前对话。页头创建菜单可打开新对话进行对话式报表创建，也可打开定时报表表单。定时报表表单只列出一份已启用报表和一家已启用店铺，复用报表参数控件，通过 `ctx.remote.schedule.create` 创建每日或每周任务，保存后在可用时打开现有自动化任务页面。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

Client 报表页订阅由自身模型维护的目录、店铺和任务快照。纯 Schema 映射器渲染常用标量和日期范围字段，未知节点回退为 JSON。运行记录表每页请求 10 条，点击整行或通过键盘打开详情，并格式化提交时间和完成时间；耗时仍保留在模型中，但当前版本不显示。定时报表表单会构建一个 `new_once` 任务指令，其中包含精确报表、单一店铺和已校验参数；每次触发都会在专用对话中准备并提交该报表，不会在运行记录中增加来源列。加入对话会先让 Host 将产物写入当前 Session 的 `.dsh/reports` 目录，再由该 Session 的输入框插入返回路径的文件引用。报表详情和运行详情共用列表/详情布局，窄屏时变为单栏导航。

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
