# DSH Bridge 会话重置实现计划

[English](2026-12-17-dsh-bridge-reset-session.md) | 中文

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**目标：** 增加 `bridge.resetSession`，使调用方可以取消活动工作、释放 Bridge 拥有的 Chrome 和 profile 存储，并让 Bridge 恢复空闲。

**架构：** 扩展现有严格协议和 `BridgeRuntime`。单个正在进行的重置 Promise 会阻止普通操作，并让并发重置调用共享同一次操作。运行时取消并等待活动 Agent 结束，关闭拥有的 Chrome，并且只在清理成功后清除状态。

**技术栈：** TypeScript、Zod、Vitest、Windows Named Pipe JSON 协议。

**设计：** `docs/superpowers/specs/2026-12-17-dsh-bridge-reset-session-design.zh.md`

## 全局约束

- 保持 `protocolVersion` 为 `1`，并保留现有响应信封。
- 保持 `bridge.resetSession` 参数严格且为空对象。
- 保留现有稳定清理错误，清理失败时绝不报告成功。
- 保持包 README 的中英文版本配对，并用当前方法约定更新现有 Bridge 设计文档。

## 审查重点

- 登录或报表期间调用重置时，不得在原操作结束前完成。
- Chrome 或 profile 清理失败后，状态必须仍可重试，而且后续成功后必须能继续下一次操作或重置。
- Bridge 已空闲时调用重置必须是不产生副作用的 `false`；重置保留的 `browser-closed` 交互时必须清除它并返回 `true`。
- 并发重置调用不得两次关闭同一个浏览器，普通工作也不得在取消和清理之间进入。
- 重置期间释放运行时不得与同一浏览器清理发生竞态。

---

### Task 1: Protocol and stable reset error

**文件：**
- 修改：`packages/downstream/ecom-agent-bridge/src/protocol.ts`
- 修改：`packages/downstream/ecom-agent-bridge/src/error.ts`
- 测试：`packages/downstream/ecom-agent-bridge/tests/protocol.spec.ts`

**接口：**
- 使用：现有严格请求信封、`BRIDGE_METHODS`、`BridgeMethodResult` 和 `BRIDGE_ERROR_CODES`。
- 产出：带空 `{}` 参数的 `bridge.resetSession`、`BridgeResetSessionResult = { reset: boolean }` 和 `BRIDGE_RESET_FAILED`。

- [x] **Step 1: 编写失败的协议测试**，断言第六个方法、严格空参数、结果结构和包含 `BRIDGE_RESET_FAILED` 的十四条错误码列表。
- [x] **Step 2: 运行 `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/protocol.spec.ts`，确认新断言因方法和错误码尚不存在而失败。**
- [x] **Step 3: 增加严格 schema、结果类型、方法映射和固定错误消息。**
- [x] **Step 4: 重新运行协议测试并确认通过。**

### Task 2: Runtime reset behavior and concurrency

**文件：**
- 修改：`packages/downstream/ecom-agent-bridge/src/bridge.ts`
- 测试：`packages/downstream/ecom-agent-bridge/tests/bridge.spec.ts`

**接口：**
- 使用：Task 1 的 `bridge.resetSession` 协议类型和 `BRIDGE_RESET_FAILED`；现有 `ActiveOperation.cancel()` 和 `ChromeManagerPort.closeSession()`。
- 产出：`BridgeRuntime.resetSession(): Promise<BridgeResetSessionResult>`。

- [x] **Step 1: 编写失败测试**，覆盖空闲时 `{ reset: false }`、打开浏览器清理时 `{ reset: true }`、保留的 `browser-closed` 清理、活动登录取消与等待、活动报表取消与等待、清理失败保留状态并允许重试、并发重置合并、重置期间阻止普通操作，以及释放等待重置。
- [x] **Step 2: 运行 `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/bridge.spec.ts`，确认新测试因重置尚不可用而失败。**
- [x] **Step 3: 增加重置保护/Promise、分发分支、取消并等待的顺序、稳定错误映射、成功空闲转换和释放协调。确保即使取消控制失败，登录取消仍等待结束。**
- [x] **Step 4: 重新运行 Bridge 测试并确认通过。**

### Task 3: Documentation and final contract

**文件：**
- 修改：`packages/downstream/ecom-agent-bridge/README.md`
- 修改：`packages/downstream/ecom-agent-bridge/README.zh.md`
- 修改：`packages/downstream/ecom-agent-bridge/README.i18n.yaml`
- 修改：`docs/superpowers/specs/2026-12-16-dsh-agent-bridge-design.md`

**接口：**
- 使用：Task 1 和 Task 2 已验证的协议与运行时约定。
- 产出：`bridge.resetSession` 的当前包文档和设计文档。

- [x] **Step 1: 在中英文 README 和 Bridge 设计文档中记录重置参数、结果、取消、清理、`false`、失败状态保留和新的稳定错误。**
- [x] **Step 2: 使用 `pnpm run verify-translation-pairing --write packages/downstream/ecom-agent-bridge/README.md` 重新记录 README 配对。**
- [x] **Step 3: 运行由 `dsh-pre-push-checks` 选择的包测试、协议测试、类型检查、lint、重复代码、翻译配对和文档检查。**
