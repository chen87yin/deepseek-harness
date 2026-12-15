# Agent Note: 下游隔离与可审计的上游补丁

Status: implemented

[English](2026-11-26-downstream-isolation-and-auditable-upstream-patches.md) | 中文

## 问题

企业 fork 修改了数百个官方路径。每次上游发版都会在桌面品牌、聊天渲染、模型设置、认证和生成目录上重新出现冲突。企业能力与上游代码树混在一起，因此评审者无法区分下游所有权和不可避免的上游修改。

## 决定

下游运行时代码位于 `packages/downstream`，通过 Cordis 行、bundle、profile 或已记录的扩展点注册。上游合并可以在该目录旁增加文件，但不能直接编辑它。每个下游包拥有自己的配置、README、测试和快照。

不可避免的上游修改保存在 `upstream-patches/` 下的有序补丁中。`manifest.json` 把每个上游变更路径分配到一个关注点，并记录所有者、原因、验证命令和替代关系。不可变的 `custom-upstream-base-0.2.3-alpha.4` 标签指定官方基线。`pnpm exec tsx scripts/downstream/apply-upstream-patches.ts` 应用补丁集；`check-upstream-patches.ts` 拒绝缺失、重复、陈旧或无法应用的归属。

根目录和子目录的 agent 指令要求在改变行为前，先决定使用扩展点、下游包，还是经过审计的补丁。`pnpm run hygiene` 和 CI 静态检查会运行 `verify-downstream-boundary` 与 `verify-upstream-patches`，pre-commit 钩子也会运行相同检查。边界检查根据相对已记录官方基线的 diff 推导新包的归属；补丁检查先逐字节比较每个已存补丁与当前上游 diff，再验证其可应用性。

抽离把操作系统 Keyring 提供方、企业品牌、生成媒体 UI 和企业模型启动移入下游包。认证的 `/api/enterprise-media` 路由流式读取 `ctx.attachments.readFileStream` 字节并支持 Range，因此已退役的 `session-controller.fileAttachment`、`UiConversation.videoUrl` 和 base64 视频传输都不再进入补丁。

生成的目录、图、锁文件、文档投影和验收快照会在应用补丁后重新生成。它们绝不手工编辑进补丁，也不作为上游源码修改保留。

## 已验证流程

已验收的更新顺序是：检出带标签的官方基线，合并官方更新，按清单顺序应用补丁，重新生成所有受拥有产物，并运行聚焦检查。不再适用的补丁各自成为一个有名称的适配任务。上游已经通过扩展点提供的能力会从补丁中删除，并移入 `packages/downstream`。

## 考虑过的替代方案

- **保留 fork 并按功能合并。** 这能保留旧提交，但每次发版的冲突成本与混入上游的界面面积成正比。
- **把企业代码移到依赖已发布 DSH 包的独立仓库。** 这段代码修改了 Electron 准入、消息渲染和已发布包不暴露的公开接口。
- **只保留 Git 补丁，不建立下游包边界。** 补丁会减少合并噪音，但能力会继续在上游包内增长，补丁集本身会成为产品定义。
- **等待上游补齐所有必需扩展点。** 这会把发布阻塞在不受控制的上游进度上。

## 验证

隔离的应用工作树通过 202 项下游测试、21 项文档门禁、类型检查、产物构建、`build:check`、依赖策略验证和补丁覆盖检查。实机 Desktop 运行加载了实际生成的 `video/mp4`，完整 2,760,557 字节响应返回 `200`，`bytes=0-31` 返回 `206`，并解码出 1440×1440、2.02 秒且 `readyState=4` 的视频。

## 影响

上游改变周围文件时补丁上下文会失效。清单和按序应用流程让失败显式暴露，但每个受影响补丁仍需适配。二进制资源在补丁评审中保留用途和重新生成来源，以便一旦存在上游路径或下游资源就进行替换。

桌面品牌、安装器资源、桌面认证外壳和 `hiddenProviderTagIds` 仍需要补丁，因为不存在完整扩展点。补丁之外的变化也可能破坏行为，因此每次上游合并后仍必须运行聚焦测试和实机验收。
