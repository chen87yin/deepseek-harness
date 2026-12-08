# Agent Note: Separate generated media content from tool execution

Status: implemented

[English](2026-11-24-generated-media-content-node.md) | 中文

## Problem

生成图片和视频结果原本渲染在 `tool-call` Chat 节点内部。把整个节点移出过程组后，工具标题、执行控件、提示词摘要和结果仍一起出现在对话正文中，因此结果看起来仍像展开的调试记录，而不是已完成内容。

如果把 Tool 节点留在过程组并只在展开时显示媒体，工作过程收起后结果又会消失。执行详情与完成内容需要独立的展示面。

## Decision

工具调用保留在 Chat 过程组中。`ui-tool` 浏览器插件为每个符合条件的 `tool/result` 另建 `generated-media` Conversation 节点。新节点只提取已落定的图片或视频附件，以及可用的模型、尺寸和时长；不把提示词复制到内容卡，并通过现有 `tool.call.generated-images` 与 `tool.call.generated-videos` 展示 slot 及相同的 Session 授权 loader 渲染。

生成媒体节点声明 `turn` 分组位置，因此位于过程折叠区之外并保持可见；原 Tool 调用则可以随思考与执行详情一起收起。

生成图片与生成视频 Tool 行只显示执行摘要和可展开的调用/结果详情，不再内嵌图库或播放器。

## Alternatives considered

- **继续把 Tool 节点放在过程组之外。** 执行信息与完成内容仍重复，无法分开两类信息。
- **把媒体保留在 Tool 展开行内。** 已完成过程收起后，结果会一起隐藏。
- **只把生成 Tool 行改得更不像工具记录。** 数据层级仍混合执行元数据与完成内容，并为每个 renderer 复制特殊样式。
- **为生成结果新增 Session 事件。** 持久 `tool/result` 已包含经过校验的附件引用和展示 metadata；第二个事件只会重复模型可见状态，不能增加回放信息。

## Consequences

过程组可以说明执行了什么，对话正文则展示产生了什么。两个节点独立派生自同一持久结果，因此回放和分页不需要新的持久格式。

附件数据会短暂同时存在于两个 Chat 节点中。Tool 行不渲染这些附件，节点数据仍受结果中已有媒体 metadata 的大小限制。

其他需要内容型结果面的 Tool 可以沿用同一切分：执行信息留在 Tool 节点，完成内容由该展示域发布为目标级内容节点。
