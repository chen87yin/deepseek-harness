# Agent Note: Separate generated media content from tool execution

Status: implemented

English | [中文](2026-11-24-generated-media-content-node.zh.md)

## Problem

Generated image and video results were rendered inside the `tool-call` Chat Node. Moving that whole Node outside the process group exposed the Tool title, execution controls, prompt summary, and result together in the conversation body. The result therefore still read as an expanded debugging record rather than finished content.

Keeping the Tool Node inside the process group while rendering media only when expanded would hide the result after the work completes. A separate presentation surface is needed for execution detail and finished content.

## Decision

Tool calls remain in the Chat process group. The `ui-tool` browser plugin registers a second `generated-media` Conversation Node from each qualifying `tool/result`. The new Node extracts only the settled image or video attachments plus model, size, and duration when available. It never copies the prompt into the content card and uses the existing `tool.call.generated-images` and `tool.call.generated-videos` presentation slots with the same Session-authorized loaders.

The generated-media Node declares the `turn` group-tree position. It therefore stays visible outside the process disclosure while the originating Tool call can fold with thinking and execution detail.

Generated image and generated video Tool rows render only their execution summary and expandable call/result detail. They no longer embed the gallery or player.

## Alternatives considered

- **Keep the Tool Node outside the process group.** This preserved duplicated execution and result content and did not separate the two information roles.
- **Keep media inside the expanded Tool row.** This hid the result whenever completed process detail folded.
- **Style the generated Tool row to look less like a Tool record.** The data hierarchy would still combine execution metadata with finished content and would require duplicated renderer-specific treatments.
- **Add a new durable Session event for generated results.** The durable `tool/result` already contains the validated attachment references and presentation metadata, so a second event would duplicate model-visible state without adding replay information.

## Consequences

The process group can describe what ran while the conversation body shows what it produced. Both Nodes derive independently from the same durable result, so replay and paging need no new persistence format.

The media attachment data is briefly present in both Chat Nodes. The Tool row does not render it, and the stored Node data remains bounded by the media metadata already present in the result.

Any other Tool that adopts a content-only result surface can follow the same split: keep execution on its Tool Node and publish a target-level content Node owned by that presentation domain.
