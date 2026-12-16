# DSH Agent Bridge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 DSH downstream 插件中实现本机 Named Pipe 服务，提供 Chrome 模板校验、平台登录浏览器生命周期、报表生成和操作取消五个 Bridge 方法。

**Architecture:** 一个 `@deepseek-ai/dsh-ecom-agent-bridge` Cordis 插件。`BridgeRuntime` 独占 `bridgeSessionId`、浏览器和当前操作；传输层只负责 Named Pipe 认证和 JSON 行消息；Chrome、Agent、文件系统和 Named Pipe 都通过窄接口接入，使状态机和失败清理不依赖真实浏览器。登录和报表分别创建临时 DSH Agent，浏览器始终由 Bridge 持有。

**Tech Stack:** TypeScript、Cordis、Schemastery、Zod、Node.js `net`/`fs`、DSH Agent/Skill/Tool/MCP API、Vitest、Windows Named Pipe、Chrome CDP、Playwright MCP。

**Spec:** [DSH Agent Bridge 功能设计](../specs/2026-12-16-dsh-agent-bridge-design.md)

**Code repository:** 以下源码路径均相对于本仓库根目录。

## Global Constraints

- 所有产品行为、配置、测试和 README 只放在 `packages/downstream/ecom-agent-bridge/`；不修改 upstream 包实现。
- upstream 文件只允许做无法由 downstream 替代的仓库接线：TypeScript workspace 注册和产品包角色声明。前者归现有 `12-workspace-registration` patch，后者归现有 `16-merchant-report-product-role` patch。
- 更新上述 upstream 文件后运行 `pnpm exec tsx scripts/downstream/generate-upstream-patches.ts` 重新生成 patch；禁止手改 `upstream-patches/patches/*.patch`。若新增了 manifest 尚未拥有的 upstream 路径，先为该路径建立唯一 owner、原因和验证命令，再生成 patch。
- 新包不在默认 profile 中挂载，因此必须在 `scripts/product-package-policy.ts` 声明为 `optional`，并通过 `pnpm run verify-product-use`。
- 生成目录、模块/配置/工具目录、锁文件和文档投影只通过对应生成器更新，不能手工改内容或写入 upstream patch。
- 对外方法严格为 `bridge.syncChromeTemplate`、`bridge.loginPlatform`、`bridge.closeBrowser`、`bridge.generateReport`、`bridge.cancelOperation`。
- `bridgeSessionId` 是调用方提供的外部不透明 ID；不得直接用作 DSH `SessionId`。
- 同一时间只有一个活动 `bridgeSessionId` 和一个 Bridge Chrome。
- 登录前结束本机全部 `chrome.exe`；关闭、正常退出和启动清理只能结束命令参数指向本 Bridge profile 根目录的 Chrome。
- 登录 Agent 只获得绑定到本次 Chrome CDP 的浏览器工具、登录凭据工具和登录结果工具；报表 Agent 只获得工作区文件工具。
- 密码、认证 token 和凭据值不得进入 prompt、Session、模型工具结果、日志或错误响应。
- 报表 Agent 只能读取指定工作区、写入该工作区的 `output`；输出固定为 `report.html`、`data.md`、`data.json`。
- 所有路径和根目录来自校验后的插件配置；不写死部署路径、Skill 名称或等待超时。
- 使用 `HarnessError` 表达预期失败，错误码使用设计文档中的稳定大写集合。
- 测试不真实结束开发者机器上的 Chrome；真实 Windows 进程操作通过可注入适配器验证。

## Review Focus

- 启动清理或关闭 Bridge 自有 Chrome 时，普通用户的 Chrome 即使也使用 `chrome.exe` 也绝不能被结束。
- 登录操作在 Chrome 已启动后失败或取消时，响应必须失败，但浏览器和 profile 仍保留给调用方执行 `bridge.closeBrowser`。
- 模板、工作区和输出路径遇到 `..`、符号链接或 Windows junction 时，解析后的真实路径仍必须位于配置根目录内。
- `bridgeSessionId` 虽然不透明，但可能含 `/`、`\\`、`..` 或控制字符；它只能进入编码后的内部标识，不能成为 profile 路径的一部分。
- Named Pipe 上一条超过 1 MiB 的消息、未认证消息或认证后的畸形 JSON 必须关闭连接，不能继续派发请求或无限缓存输入。
- 全局组合提供 shell、浏览器或普通文件工具时，受限 Agent 不能继承它们；报表 Agent 不能借绝对路径读取工作区外文件。

---

### Task 1: 建立 downstream 插件、协议和错误类型

**Files:**
- Create: `packages/downstream/ecom-agent-bridge/package.json`
- Create: `packages/downstream/ecom-agent-bridge/tsconfig.json`
- Create: `packages/downstream/ecom-agent-bridge/tsdown.config.ts`
- Create: `packages/downstream/ecom-agent-bridge/src/protocol.ts`
- Create: `packages/downstream/ecom-agent-bridge/src/config.ts`
- Create: `packages/downstream/ecom-agent-bridge/src/error.ts`
- Create: `packages/downstream/ecom-agent-bridge/src/index.ts`
- Modify: `tsconfig.host.json`
- Modify: `scripts/product-package-policy.ts`
- Modify: `upstream-patches/manifest.json`
- Regenerate: `upstream-patches/patches/12-workspace-registration.patch`
- Regenerate: `upstream-patches/patches/16-merchant-report-product-role.patch`
- Regenerate: `pnpm-lock.yaml`
- Test: `packages/downstream/ecom-agent-bridge/tests/protocol.spec.ts`

**Interfaces:**
- Consumes: `HarnessError`、Zod、Schemastery、`package.json` 当前版本和 DSH package constraints。
- Produces:
  - `BRIDGE_METHODS = ['bridge.syncChromeTemplate', 'bridge.loginPlatform', 'bridge.closeBrowser', 'bridge.generateReport', 'bridge.cancelOperation'] as const`
  - `BridgeMethod`、每个方法的严格参数和结果类型
  - `BridgeErrorCode` 与 `BridgeError`
  - `BridgeConfig { chromeExecutablePath, chromeStartupTimeoutMs, chromeExitTimeoutMs, templateRoot, templateMarkerPath, profileRoot, workspaceRoot, extensionId, loginSkillName, reportSkillName }`
  - 根包默认导出 `name`、`inject`、`Config`、`apply`

- [ ] **Step 1: 写协议和配置失败测试**

在 `protocol.spec.ts` 断言五个方法只接受设计文档中的字段；`protocolVersion !== 1`、未知方法、缺少必填字段和多余字段都失败。增加 `loginPassword` 不进入任何错误消息或日志表述的用例。

断言 `BridgeErrorCode` 恰好包含设计文档的十二个公开错误码，防止发送错误码或遗漏调用方需要处理的失败。

断言 `BridgeConfig` 拒绝相对路径、空 Skill 名和非正等待时间。

- [ ] **Step 2: 运行测试并确认失败**

Run: `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/protocol.spec.ts`

Expected: FAIL，模块和导出尚不存在。

- [ ] **Step 3: 建立包并实现协议**

按 `docs/cookbook/adding-a-package.md` 建立 Host 包骨架，并使用现有 downstream 包的 `tsdown.config.ts` 模式。`protocol.ts` 用 Zod 定义认证消息、请求信封、五个参数对象和响应对象；`error.ts` 定义 `BridgeError extends HarnessError`，只包含设计文档列出的错误码和可公开消息。

`index.ts` 此时只完成插件声明和配置校验，不启动服务。

该插件按配置显式挂载，不进入任何默认 profile。在 `scripts/product-package-policy.ts` 增加 `packages/downstream/ecom-agent-bridge` 的 `optional` 角色及准确原因。该 upstream 文件已由 `16-merchant-report-product-role` 拥有。

更新 `upstream-patches/manifest.json` 中 patch `16-merchant-report-product-role` 的 `title`、`concern`、`reason` 和 `replaces`，把该文件中声明的 optional downstream product roles 完整覆盖 merchant report 和 ecom agent bridge。保留现有 patch id、文件和路径 ownership，不把同一 `scripts/product-package-policy.ts` 分配给第二个 patch。

运行 `pnpm install` 注册 workspace 并生成锁文件。运行 `pnpm run gen-tsconfig-paths` 更新 `tsconfig.base.json`，再把新 Host 包加入 `tsconfig.host.json`；这两个 upstream 文件已由 `12-workspace-registration` 拥有。不得手工编辑 `upstream-patches/` 下的 patch；运行：

`pnpm exec tsx scripts/downstream/generate-upstream-patches.ts`

确认 `upstream-patches/manifest.json` 中两个现有 patch 的 `include` 已覆盖全部改动路径，且没有新增未归属的 upstream 路径。

- [ ] **Step 4: 运行协议测试和编译检查**

Run: `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/protocol.spec.ts`

Run: `pnpm exec tsc -b packages/downstream/ecom-agent-bridge/tsconfig.json`

Run: `pnpm run verify-downstream-boundary`

Run: `pnpm run verify-upstream-patches`

Run: `pnpm run verify-product-use`

Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add pnpm-lock.yaml tsconfig.host.json tsconfig.base.json scripts/product-package-policy.ts \
  upstream-patches/manifest.json \
  upstream-patches/patches/12-workspace-registration.patch \
  upstream-patches/patches/16-merchant-report-product-role.patch \
  packages/downstream/ecom-agent-bridge
git commit -m "feat: scaffold ecom agent bridge protocol"
```

---

### Task 2: 实现 Bridge 会话和操作状态机

**Files:**
- Create: `packages/downstream/ecom-agent-bridge/src/session-state.ts`
- Test: `packages/downstream/ecom-agent-bridge/tests/session-state.spec.ts`

**Interfaces:**
- Consumes: `BridgeMethod`、`bridgeSessionId`。
- Produces:
  - `BridgeSessionPhase = 'idle' | 'login-running' | 'browser-open' | 'browser-closed' | 'report-running'`
  - `BridgeSessionState` 判别联合
  - `assertCanLogin(state, id)`、`assertCanReport(state, id)`、`assertCanClose(state, id)`
  - 明确的状态转换函数，失败转换不修改当前状态
  - `ActiveOperation { kind: 'login' | 'report'; bridgeSessionId; cancel(): Promise<void> }`

- [ ] **Step 1: 写生命周期表测试**

断言以下序列：

```text
idle -> login-running(A) -> browser-open(A)
browser-open(A) --report(A)--> reject
browser-open(A) --login(B)--> reject
browser-open(A) -> browser-closed(A)
browser-closed(A) --report(A)--> report-running(A) -> idle
idle --report(B)--> report-running(B) -> idle
```

另断言报表成功或失败后都回到 `idle`；登录在 Chrome 启动前失败时释放 ID，在 Chrome 启动后失败或取消时进入 `browser-open`。

- [ ] **Step 2: 运行测试并确认失败**

Run: `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/session-state.spec.ts`

Expected: FAIL，状态模块不存在。

- [ ] **Step 3: 实现状态转换**

用一个可判别联合保存 ID、阶段、拥有的浏览器和当前操作。所有检查和占位在同一次同步调用中完成，避免一个请求检查空闲后、另一个请求先占用槽位。取消只作用于当前登录或报表操作，不改变浏览器所有权。

- [ ] **Step 4: 运行测试**

Run: `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/session-state.spec.ts`

Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/downstream/ecom-agent-bridge/src/session-state.ts packages/downstream/ecom-agent-bridge/tests/session-state.spec.ts
git commit -m "feat: model bridge session lifecycle"
```

---

### Task 3: 校验模板和工作区路径

**Files:**
- Create: `packages/downstream/ecom-agent-bridge/src/paths.ts`
- Create: `packages/downstream/ecom-agent-bridge/src/template.ts`
- Test: `packages/downstream/ecom-agent-bridge/tests/paths.spec.ts`
- Test: `packages/downstream/ecom-agent-bridge/tests/template.spec.ts`

**Interfaces:**
- Consumes: `BridgeConfig`、`bridge.syncChromeTemplate` 参数。
- Produces:
  - `containedPath(root, candidate, mode): Promise<string>`，返回规范绝对路径，`mode` 为 `directory` 或 `file`
  - `TemplateCatalog.sync(request): Promise<{ accepted: true; state }>`
  - `TemplateCatalog.requireReady(): TemplateRecord`
  - 有效模板记录只包含目录、扩展 ID、扩展版本、Chrome 版本和初始化时间

- [ ] **Step 1: 写路径和模板测试**

通过临时目录覆盖合法子目录、其他根目录、不存在的路径、目录逃逸和文件替代目录。Windows 用例创建 junction，其他平台创建符号链接，断言指向根目录外的链接被拒绝。

模板测试断言：标记文件必须存在且字段与请求一致；扩展 ID 必须等于配置；模板目录不能等于活动 profile；非 `ready` 或校验失败后 `requireReady()` 抛出 `TEMPLATE_NOT_READY`。

`ready` 请求的路径或标记校验失败返回 `TEMPLATE_INVALID`，并清除此前可用模板。

- [ ] **Step 2: 运行测试并确认失败**

Run: `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/paths.spec.ts packages/downstream/ecom-agent-bridge/tests/template.spec.ts`

Expected: FAIL，路径和模板模块不存在。

- [ ] **Step 3: 实现路径约束和模板目录**

先按配置根解析，再解析候选路径及父目录的真实路径；使用大小写不敏感的 Windows 路径比较，同时拒绝不同盘符。`TemplateCatalog` 只保存已校验记录，不复制或修改模板。

模板标记使用已配置的 `templateMarkerPath`；读取后校验其 `templateDirectory` 与请求和规范模板目录一致，并校验标记中的扩展 ID。

- [ ] **Step 4: 运行测试**

Run: `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/paths.spec.ts packages/downstream/ecom-agent-bridge/tests/template.spec.ts`

Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/downstream/ecom-agent-bridge/src/paths.ts packages/downstream/ecom-agent-bridge/src/template.ts packages/downstream/ecom-agent-bridge/tests
git commit -m "feat: validate bridge template and paths"
```

---

### Task 4: 管理 Chrome 进程和会话 profile

**Files:**
- Create: `packages/downstream/ecom-agent-bridge/src/chrome.ts`
- Create: `packages/downstream/ecom-agent-bridge/src/cdp.ts`
- Test: `packages/downstream/ecom-agent-bridge/tests/chrome.spec.ts`

**Interfaces:**
- Consumes: `BridgeConfig`、模板记录、`bridgeSessionId`。
- Produces:
  - `ChromeProcess { pid; executablePath; commandLine }`
  - `ChromeBackend { list(): Promise<ChromeProcess[]>; terminate(pids, tree): Promise<void>; waitForPidsToExit(pids, timeoutMs): Promise<void>; launch(options): Promise<OwnedChrome> }`
  - `OwnedChrome { bridgeSessionId; profileDirectory; cdpEndpoint; process: ChromeProcess; close(): Promise<void> }`
  - `ChromeManager.endAllChrome()`、`createSession(template, id)`、`closeSession(chrome)`、`cleanupResiduals(activeId?)`

- [ ] **Step 1: 写 Chrome 生命周期测试**

使用内存进程表断言：

- `endAllChrome()` 结束所有 `chrome.exe` 并等待退出。
- `cleanupResiduals()` 只结束 `--user-data-dir` 位于本 Bridge profile 根目录的进程。
- 普通用户的 Chrome 不匹配 profile 根目录时不被结束后清理。
- 含路径分隔符、上级目录片段和控制字符的 `bridgeSessionId` 仍映射到 profile 根目录下的固定摘要目录。
- 创建会话前 profile 根目录中非活动目录全部删除，活动 profile 保留。
- 正常启动只产生一个可见 Chrome，参数包含独立 `--user-data-dir` 和 `--remote-debugging-port=0`。
- Chrome 在调用 `closeSession()` 前已经退出时仍删除对应 profile。
- 关闭先请求 CDP `Browser.close`，超时后只终止该 Chrome 的进程树；profile 删除失败返回 `PROFILE_CLEANUP_FAILED`。

- [ ] **Step 2: 运行测试并确认失败**

Run: `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/chrome.spec.ts`

Expected: FAIL，Chrome 管理器不存在。

- [ ] **Step 3: 实现 Windows Chrome 适配器和可注入管理器**

真实 Windows 后端枚举 `chrome.exe` 的 PID 和命令行，参数结束由系统进程 API 执行，不使用字符串拼接的 shell 命令。启动后等待 profile 中的 `DevToolsActivePort` 和 CDP 版本接口就绪，再返回端点。

模板复制到 `profileRoot/<sha256(bridgeSessionId)>/profile`，不写回模板。目录名使用固定长度摘要，不保留调用方 ID 的原始字符。Bridge 自有 Chrome 的关闭和残留清理使用子进程管理与 CDP；只有 `endAllChrome()` 按 `chrome.exe` 名称结束全部实例。

- [ ] **Step 4: 运行测试**

Run: `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/chrome.spec.ts`

Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/downstream/ecom-agent-bridge/src/chrome.ts packages/downstream/ecom-agent-bridge/src/cdp.ts packages/downstream/ecom-agent-bridge/tests/chrome.spec.ts
git commit -m "feat: manage bridge chrome and profiles"
```

---

### Task 5: 执行受限 Skill Agent

**Files:**
- Create: `packages/downstream/ecom-agent-bridge/src/agent-runtime.ts`
- Test: `packages/downstream/ecom-agent-bridge/tests/agent-runtime.spec.ts`

**Interfaces:**
- Consumes: `ctx.agents`、`ctx.skills`、`renderSkillContent`、`AgentHandle`。
- Produces:
  - `runSkill(request): Promise<SkillRunResult>`
  - `SkillRunRequest { kind; bridgeSessionId; cwd; skillName; message; setup; cancelSignal }`
  - `SkillRunResult = { status: 'completed'; value } | { status: 'cancelled' } | { status: 'failed'; cause }`
  - 每次运行生成独立内部 `SessionId`，格式为 `bridge:<encoded-hash>:<kind>:<uuid>`

- [ ] **Step 1: 写 Agent 生命周期测试**

用假 Agent 断言：Skill 通过 `ctx.skills.get()` 取得并渲染到第一条用户消息；创建参数包含内部 `SessionId`、工作目录和 `setup`；只提交一次 `agent.followup()`；取消调用 `agent.cancel({ kind: 'user' })`；成功、失败和取消都在 `finally` 中调用 `handle.dispose()`。

断言调用方 `bridgeSessionId` 不会作为内部 `SessionId`；只有调用方明确设置成功结果，运行才会返回成功。

- [ ] **Step 2: 运行测试并确认失败**

Run: `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/agent-runtime.spec.ts`

Expected: FAIL，Agent 运行器不存在。

- [ ] **Step 3: 实现一次性 Skill 运行器**

从 `ctx.skills.get(skillName)` 取得 Skill 并用 `renderSkillContent()` 渲染为输入。调用 `ctx.agents.create()`，执行一次 `followup()` 并等待这一次独占 Agent 进入空闲；没有轮询 Agent 状态的循环。取消时设置操作原因并调用 `agent.cancel()`，随后等待 Agent 收敛。始终在 `finally` 中释放 Agent。

- [ ] **Step 4: 运行测试**

Run: `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/agent-runtime.spec.ts`

Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/downstream/ecom-agent-bridge/src/agent-runtime.ts packages/downstream/ecom-agent-bridge/tests/agent-runtime.spec.ts
git commit -m "feat: run bridge operations as scoped agents"
```

---

### Task 6: 绑定登录浏览器和凭据工具

**Files:**
- Create: `packages/downstream/ecom-agent-bridge/src/login-tools.ts`
- Create: `packages/downstream/ecom-agent-bridge/src/credentials.ts`
- Test: `packages/downstream/ecom-agent-bridge/tests/login-tools.spec.ts`

**Interfaces:**
- Consumes: 登录 Agent 的 scoped context、`OwnedChrome.cdpEndpoint`、`loginProfiles`、Playwright MCP。
- Produces:
  - `mountLoginTools(agentCtx, chrome, profiles): LoginOperationControl`
  - 每个 Agent 私有 MCP 浏览器工具，启动参数固定包含 `--cdp-endpoint <本次端点>`，不包含 launch/isolated 模式
  - 工具 `bridge_login_fill({ platform, accountSelector, passwordSelector, submitSelector? })`
  - 工具 `bridge_login_result({ succeeded, reason? })`
  - `LoginOperationControl.result()`、`cancel()`、`clearCredentials()`

- [ ] **Step 1: 写工具和秘密隔离测试**

断言登录 Agent 的工具只包含 Playwright MCP 工具、`bridge_login_fill` 和 `bridge_login_result`；全局 `read`、`write`、`pwsh` 和第二个浏览器启动工具均不可见。

断言 `bridge_login_fill` 的 schema 和结果没有账号或密码字段；当前页面 origin 不等于该平台 `loginUrl` origin 时拒绝填入；工具只向 Host 凭据存储取值并通过浏览器页面填入。检查捕获到的 Agent 消息、工具事件和日志序列化结果中均不出现密码值。

断言成功 Skill 正常结束但没有调用 `bridge_login_result` 时得到 `LOGIN_FAILED`，调用 `{ succeeded: false }` 也得到 `LOGIN_FAILED`。

- [ ] **Step 2: 运行测试并确认失败**

Run: `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/login-tools.spec.ts`

Expected: FAIL，登录工具模块不存在。

- [ ] **Step 3: 实现按操作挂载的浏览器和凭据能力**

通过 DSH MCP 客户端在登录 Agent scope 内挂载固定版本的 `@playwright/mcp`，只传入本次 CDP 端点。把凭据放在 closure 持有的 Host 存储中，`bridge_login_fill` 直接操作当前页面；返回值只说明是否填入和提交。用登录 URL 的 origin 校验目标页面，避免密码被填到其他来源。

`bridge_login_result` 只保存当前操作的结构化成功或失败结果。无论运行成功、失败或取消，`finally` 都清空凭据引用和一次性控制对象。

- [ ] **Step 4: 运行测试**

Run: `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/login-tools.spec.ts`

Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/downstream/ecom-agent-bridge/src/login-tools.ts packages/downstream/ecom-agent-bridge/src/credentials.ts packages/downstream/ecom-agent-bridge/tests/login-tools.spec.ts
git commit -m "feat: bind bridge login tools to owned chrome"
```

---

### Task 7: 限制报表工作区并校验产物

**Files:**
- Create: `packages/downstream/ecom-agent-bridge/src/report-tools.ts`
- Create: `packages/downstream/ecom-agent-bridge/src/artifacts.ts`
- Test: `packages/downstream/ecom-agent-bridge/tests/report-tools.spec.ts`
- Test: `packages/downstream/ecom-agent-bridge/tests/artifacts.spec.ts`

**Interfaces:**
- Consumes: 已验证的 `workspaceDirectory`、报表 Skill、Agent scoped context。
- Produces:
  - `mountReportTools(agentCtx, workspace): void`
  - 报表 Agent 独有的标准文件工具名 `read`、`write`、`edit`，其中读取限于工作区，写入和修改限于 `workspace/output`
  - `validateWorkspaceInputs(workspace): Promise<void>`
  - `collectArtifacts(workspace): Promise<ReportArtifact[]>`
  - `ReportArtifact { type, path, contentType, sizeBytes, sha256 }`

- [ ] **Step 1: 写隔离和产物测试**

断言报表 Agent 看不到浏览器、shell、搜索或全局普通文件工具。通过 `read` 读取工作区外绝对路径、逃逸路径或指向工作区外的链接时失败；通过 `write`/`edit` 写工作区输入或 `output` 以外路径时失败。

断言输入缺少 `input.json`、`parameters.json` 或 `modules/` 时返回 `INVALID_WORKSPACE`。断言三个指定普通文件齐全时按固定顺序返回相对路径、大小和 SHA-256；缺少文件、链接、目录替代文件或类型不符时返回 `REPORT_GENERATION_FAILED`。

- [ ] **Step 2: 运行测试并确认失败**

Run: `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/report-tools.spec.ts packages/downstream/ecom-agent-bridge/tests/artifacts.spec.ts`

Expected: FAIL，报表工具和产物模块不存在。

- [ ] **Step 3: 实现报表工具和产物检查**

为报表 Agent 建立只含三个标准文件工具名的独立 tool scope。所有路径先解析为工作区内的真实路径再委托文件操作；读取允许整个工作区，写操作只允许 `output`。进入 Agent 前验证输入，运行前清空 `output`，避免旧文件被当成本次产物。

Agent 结束后只接受 `output` 下三个指定普通文件，并流式计算摘要和字节数；任何越界链接、非普通文件或缺失文件都使本次报表失败。

- [ ] **Step 4: 运行测试**

Run: `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/report-tools.spec.ts packages/downstream/ecom-agent-bridge/tests/artifacts.spec.ts`

Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/downstream/ecom-agent-bridge/src/report-tools.ts packages/downstream/ecom-agent-bridge/src/artifacts.ts packages/downstream/ecom-agent-bridge/tests
git commit -m "feat: confine report agents and validate artifacts"
```

---

### Task 8: 串联五个方法、Named Pipe 和插件生命周期

**Files:**
- Create: `packages/downstream/ecom-agent-bridge/src/bridge.ts`
- Create: `packages/downstream/ecom-agent-bridge/src/server.ts`
- Modify: `packages/downstream/ecom-agent-bridge/src/index.ts`
- Test: `packages/downstream/ecom-agent-bridge/tests/bridge.spec.ts`
- Test: `packages/downstream/ecom-agent-bridge/tests/server.spec.ts`
- Test: `packages/downstream/ecom-agent-bridge/tests/plugin.spec.ts`

**Interfaces:**
- Consumes: Tasks 1–7 的协议、状态机、模板、Chrome、Agent、登录工具、报表工具和产物检查。
- Produces:
  - `BridgeRuntime.invoke(method, params)` 与 `cancelOperation(params)`
  - `NamedPipeServer.start()`、`close()` 和每连接认证状态
  - 原子发现文件 `%LOCALAPPDATA%\ecom-chrom-bridge\dsh-bridge.json`
  - 插件正常卸载时的取消、自有 Chrome 关闭和 profile 删除

- [ ] **Step 1: 写流程、传输和清理测试**

在 `bridge.spec.ts` 用假依赖断言：

- `syncChromeTemplate` 只更新模板状态。
- 无模板登录返回 `TEMPLATE_NOT_READY`，已有其他活动 ID 时返回 `BRIDGE_SESSION_BUSY`，不能结束已有 Chrome 或启动第二个浏览器。
- `loginPlatform` 依次检查模板和槽位、结束全部 Chrome、清理残留、复制并启动一个 Chrome、运行登录 Agent；成功后保留浏览器。
- 无法结束全部 Chrome 或无法启动会话 Chrome 时分别返回 `CHROME_CLOSE_FAILED`、`CHROME_LAUNCH_FAILED`，且不启动登录 Agent。
- 登录 Agent 启动失败或取消后，错误响应不关闭已启动的浏览器。
- `closeBrowser` 关闭进程、等待退出、删除 profile 后才返回成功。
- `generateReport` 在无浏览器时可直接运行；同一 ID 有打开浏览器时返回 `BROWSER_STILL_OPEN`；关闭后可用同一 ID 运行一次。
- 取消登录和取消报表分别产生 `LOGIN_CANCELLED`、`REPORT_CANCELLED`。
- 登录结果已经写入、但 Agent 尚未收敛时收到取消，取消仍优先并返回 `LOGIN_CANCELLED`。

在 `server.spec.ts` 用内存双向流覆盖未认证请求、错误 token、错误协议版本、畸形行和 1 MiB 边界；这些输入必须关闭连接且不调用 `BridgeRuntime`。在 Windows 上另用真实 Named Pipe 测试一次认证、请求和响应。

- [ ] **Step 2: 运行测试并确认失败**

Run: `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/bridge.spec.ts packages/downstream/ecom-agent-bridge/tests/server.spec.ts packages/downstream/ecom-agent-bridge/tests/plugin.spec.ts`

Expected: FAIL，运行时、传输和插件接线不存在。

- [ ] **Step 3: 实现流程编排**

`BridgeRuntime` 只调用各适配器并持有状态机，不包含 Chrome 参数构造、文件读写或模型逻辑。登录和报表分别渲染配置的 Skill；登录结果来自 `bridge_login_result`，报表结果来自产物检查。所有失败映射为 `BridgeError`，公开消息不拼接底层密码或 token。

- [ ] **Step 4: 实现 Named Pipe 和发现文件**

启动时首先生成随机管道名和认证 token，扫描并清理本 Bridge 残留，然后开始监听。认证后按换行读取 JSON；在累计上一条消息字节数时检查 1 MiB 上限。普通请求和取消请求都只调用公开方法。

发现文件先写同目录临时文件再原子替换；正常退出只在发现文件仍属于当前实例时删除它。卸载先停止接收新连接并取消当前 Agent，再关闭自有 Chrome、删除 profile、关闭管道和清理发现文件。

- [ ] **Step 5: 运行聚焦测试**

Run: `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests`

Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add packages/downstream/ecom-agent-bridge/src packages/downstream/ecom-agent-bridge/tests
git commit -m "feat: serve dsh ecom agent bridge"
```

---

### Task 9: 补齐插件文档并完成仓库验证

**Files:**
- Create: `packages/downstream/ecom-agent-bridge/README.md`
- Create: `packages/downstream/ecom-agent-bridge/README.zh.md`
- Create: `packages/downstream/ecom-agent-bridge/README.i18n.yaml`
- Modify: `packages/downstream/README.md`
- Modify: `packages/downstream/README.zh.md`

**Interfaces:**
- Consumes: 最终 `Config`、五个方法、具名错误码和测试覆盖。
- Produces: 英文和中文包文档，以及 downstream 包目录中的入口。

- [ ] **Step 1: 写包文档**

记录配置字段、五个方法、`bridgeSessionId` 生命周期、浏览器所有权、Agent 工具限制、密码隔离、错误码和清理行为。说明该包面向 Windows 专用受控机器，登录前会结束本机全部 Chrome。

README 按 `docs/cookbook/adding-a-package.md` 包含 `Model Experience` 和 `Known Limitations and Deferred Work`，只记录实际存在的模型工具和限制。

- [ ] **Step 2: 更新 downstream 包目录**

在英文和中文目录表加入 `ecom-agent-bridge/`，描述保持简短。

- [ ] **Step 3: 运行文档和边界检查**

Run: `pnpm run verify-downstream-boundary`

Run: `pnpm run verify-upstream-patches`

Run: `pnpm run verify-product-use`

Run: `pnpm run test:docs`

Expected: 全部 PASS。

- [ ] **Step 4: 通过生成器更新仓库投影并运行最新源码检查**

Run: `pnpm run doc-sync`

Expected: 配置目录、模块图、工具目录、包文档投影和翻译配对状态由生成器更新；不要手工编辑生成文件，也不要向 upstream patch 加入生成文件。

Run: `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests`

Run: `pnpm run build:artifacts`

Run: `pnpm run build:check`

Run: `pnpm run hygiene`

Expected: 全部 PASS。

- [ ] **Step 5: 只暂存本任务产生的文件并提交**

查看 `git status --short`，只暂存本包的英文 README、中文 README、downstream 包目录的中英文 README，以及 `pnpm run doc-sync` 因本包新增的配置/工具/模块/文档投影而实际修改的文件。不得使用目录通配符把无关改动一起加入。

```bash
git add packages/downstream/ecom-agent-bridge/README.md packages/downstream/ecom-agent-bridge/README.zh.md packages/downstream/ecom-agent-bridge/README.i18n.yaml packages/downstream/README.md packages/downstream/README.zh.md packages/downstream/README.i18n.yaml
# 再按 git status 逐个加入本包新增引起的生成文件
git commit -m "docs: document ecom agent bridge"
```
