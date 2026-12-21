# 报表中心重设计规格

[English](2026-12-20-report-center-redesign.md) | 中文

状态：已实现。

## 目标

围绕现有 API 已返回的字段重做商户报表中心，使报表生成只使用一个店铺，并为用户提供将生成产物加入对话的方式。

## API 事实

设计不得编造 API 不提供的数据。

- `GET /report-tasks` 返回 `id`、`name`、`description`、`parameterSchema`、`sortOrder` 和 `selected`。它没有分类、报表类型、图标、输出列表或最近运行字段。
- `GET /shops` 返回 `id`、`name`、`status` 和 `platforms`。`status` 是字符串；只有状态为 `ENABLED` 的店铺可选。
- `GET /report-jobs` 返回 `id`、`reportId`、`reportName?`、`status`、`errorCode?`、`errorMessage?`、`createdAt` 和 `finishedAt?`。它不包含店铺、参数和产物数据。
- `GET /report-jobs/{id}` 增加 `parameterValues`、`shopIds`、`startedAt?` 和 `artifacts`。产物包含 `type`、`fileName`、`contentType`、`sizeBytes` 和 `downloadUrl`。
- `POST /report-jobs` 接受 `requestId`、`reportId`、`shopIds` 和 `parameters`。`shopIds` 是数组。
- 状态值为 `QUEUED`、`RUNNING`、`SUCCEEDED`、`FAILED` 和 `CANCELED`。只有显式刷新后状态才会变化。

## 决策

- 店铺选择器为单选。提交时发送 `shopIds: [selectedShopId]`。
- 定时生成报表不在运行记录中增加来源标记。
- 报表目录只展示报表名称、说明和启用状态。
- 报表详情展示启用开关和由 `parameterSchema` 推导的字段。它不展示最近运行摘要，因为 API 没有权威的单报表最近运行值。
- 生成面板只渲染参数映射器支持的字段。它不增加日期快捷项。
- 运行记录列表展示报表名称、提交时间、耗时和状态。详情在加载 `getJob` 后展示店铺、参数和产物。
- 创建入口暴露对话创建和定时生成。对话创建使用 Host 拥有的模型工具，不增加新的报表配置表单。

## 用户流程

### 报表库

页面保持稳定的列表加详情布局。选中一行不会改变列表列宽。

- 列表中的每份报表都使用同一种中性文档图标。
- 每一行展示名称、说明和 `已启用` 或 `未启用` 标签。
- 搜索在客户端过滤完整报表目录。
- `仅看已启用` 过滤到 `selected === true` 的报表。
- 详情展示报表名称、说明、启用开关，以及由 Schema 推导的店铺和参数要求。
- 主操作是 `生成报表`。报表未启用时该操作禁用并显示原因说明。

### 生成报表

生成视图是右侧面板。

- 店铺选择是单选列表。禁用店铺保持可见并标记为 `不可选`。
- 参数由 `parameterFields` 渲染。未知 Schema 节点沿用现有 JSON 回退。
- 页脚展示报表、所选店铺和已输入值的摘要。
- 提交失败时保留表单值和现有 `requestId`。
- 成功后选中运行记录中的新任务。

### 运行记录

该视图是表格加详情面板。

- 状态筛选使用现有状态枚举和手动刷新。
- 耗时由 `createdAt` 和 `finishedAt` 计算；缺少 `finishedAt` 时显示 `—`。
- 详情通过已加载的店铺目录将店铺 ID 解析为名称。
- 产物提供预览、下载和加入对话操作。

### 创建报表入口

页头暴露一个分段式 `创建报表` 操作。

- `通过对话创建` 打开新对话，并预填可编辑的报表请求。Host 注册 `report_catalog`、`report_schedule`、`report_prepare` 和 `report_generate`，让对话发现已启用报表和店铺、校验参数、创建每日或每周报表任务、准备一个精确的单店铺请求、在交互回合中确认，并以幂等方式提交。
- `定时生成` 打开定时报表表单，选择一份已启用报表和一家已启用店铺，复用报表参数控件，并选择每日或每周的本地时间。保存时调用现有 Schedule 服务，并打开自动化任务页面。

报表中心拥有这一报表专用配置流程，Schedule 服务负责任务存储、循环校验、投递和后续管理。创建的任务使用 `new_once`，并接收包含报表 ID、店铺 ID 和已校验参数的精确指令。定时消息使用相同的请求准备和提交工具；其定时消息来源携带用户创建任务时给出的授权，因此每次触发不会再次显示交互确认，也不会在报表运行记录中增加来源列。

### 将生成内容加入对话

每个产物行都暴露 `添加到对话`。

- `添加到当前对话` 将产物保存为本地文件，并把现有 `@path` 文件引用插入当前输入框草稿。
- 当前没有可编辑对话时，该操作报告失败并保持产物不变。
- `仅下载文件` 保持现有直接下载行为。
- 客户端不会把远端产物字节复制到消息中。它先把产物落地为本地文件，再复用现有文件引用机制。

## 非目标

- 本包中的循环调度存储与投递；这些能力归 Schedule 服务所有。
- 自动轮询任务。
- 在报表中心编辑、暂停、立即运行或删除定时报表；这些操作仍由现有自动化任务页面负责。
- 每日和每周报表控件之外的高级调度规则。
- 新的引用或附件机制。
- 在应用内执行 HTML。
- 持久化报表生成草稿。

## 归属边界

运行时代码改动保持在 `packages/downstream` 下。

- Host 改动属于 `packages/downstream/merchant-report`。
- Client 改动属于 `packages/downstream/merchant-report-ui`。
- Bundle 改动属于 `packages/downstream/merchant-report-bundle`。
- 不可避免的上游修改必须作为有序 `upstream-patches` 条目记录。本设计目前不针对任何上游运行时修改。

## 实现决策

- `materializeArtifact` 接收 Session ID、任务 ID、产物类型和文件名，重新读取权威产物地址，只从 API origin 与配置的产物 origin 下载并限制重定向和字节数，以不覆盖方式写入 `.dsh/reports`，再通过现有对话引用 API 返回插入所需的本地路径。
- 对话创建使用现有新 Session Shell 操作。Host 拥有的工具把每个已准备请求绑定到其 Session，按报表 Schema 校验参数对象，在重试时复用同一个幂等键，并要求普通用户回合中准备的请求取得交互确认。定时创建根据所选报表、单一店铺、已校验参数和每日或每周时间构建 `new_once` 的 `ScheduleCreateRequest`；循环投递仅在请求准备和提交都发生在定时回合内时复用相同报表工具。
