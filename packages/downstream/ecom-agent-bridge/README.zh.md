---
description: "通过经过认证的 Windows Named Pipe，为同机应用执行本地 Chrome 登录和报表生成。"
kind: "package-reference"
---

# @deepseek-ai/dsh-ecom-agent-bridge

[English](README.md) | 中文

## 概述

使用此包可以让同机 Windows 应用通过经过认证的 Named Pipe 请求 Chrome 模板校验、平台登录、浏览器生命周期管理、会话重置和报表生成。桥接服务会保留登录 Chrome 供调用方继续使用，并在不启动浏览器的情况下执行报表生成。随包提供的 Web 和 Desktop profile 会在 Windows 上启用它。它面向专用受控 Windows 机器，并在每次登录前结束本机全部 Chrome 进程。它不初始化模板、不连接扩展、不访问业务服务，也不保存调用方业务状态。

## 目录

- [使用此包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用此包

随包提供的 Web 和 Desktop profile 通过 `@deepseek-ai/dsh-merchant-report-bundle` 在 Windows 上包含此包。其他 profile 可显式挂载它，或覆盖随包提供的配置。

### 适用场景

当本地 Windows 调用方需要把 Chrome 登录和报表生成交给 DSH，同时继续拥有任务、上传和业务数据时，选择此包。它不是通用远程自动化服务：调用方使用同用户 Named Pipe，准备 Chrome 模板，配置登录 Skill，并为每次报表请求选择报表 Skill 和店铺。

### 最小配置

直接挂载时必须提供所有字段，路径会在对应操作使用路径前完成校验。

```yaml
- name: '@deepseek-ai/dsh-ecom-agent-bridge'
  config:
    chromeExecutablePath: 'C:\Program Files\Google\Chrome\Application\chrome.exe'
    chromeStartupTimeoutMs: 30000
    chromeExitTimeoutMs: 15000
    templateRoot: 'C:\Users\user\AppData\Local\ecom-chrom-bridge'
    templateMarkerPath: 'C:\Users\user\AppData\Local\ecom-chrom-bridge\chrome-template.json'
    profileRoot: 'C:\Users\user\AppData\Local\DeepSeek Harness\ecom-agent-bridge\tasks'
    workspaceRoot: 'C:\Users\user\AppData\Local\ecom-chrom-bridge\jobs'
    extensionId: 'dlioojcceacbffnbinpchecondjfkaje'
    loginSkillName: 'platform-login'
```

生成的[配置目录](../../../docs/config-catalog.zh.md#deepseek-aidsh-ecom-agent-bridge)是所有可接受字段的权威来源。

随包提供的 Web 和 Desktop profile 在 Windows 上提供以下默认值：`ProgramFiles` 下的 Chrome；位于 `%LOCALAPPDATA%\ecom-chrom-bridge` 下的 `templateRoot`、`templateMarkerPath` 与 `workspaceRoot`（标记文件为 `chrome-template.json`，工作区位于 `jobs`）；位于 `%LOCALAPPDATA%\DeepSeek Harness\ecom-agent-bridge\tasks` 下的 `profileRoot`；扩展 ID `dlioojcceacbffnbinpchecondjfkaje`；登录 Skill `platform-login`；以及 30000 ms 和 15000 ms 的超时。可使用对应的 `DSH_ECOM_AGENT_BRIDGE_*` 环境变量（`CHROME_EXECUTABLE_PATH`、`CHROME_STARTUP_TIMEOUT_MS`、`CHROME_EXIT_TIMEOUT_MS`、`TEMPLATE_ROOT`、`TEMPLATE_MARKER_PATH`、`PROFILE_ROOT`、`WORKSPACE_ROOT`、`EXTENSION_ID`、`LOGIN_SKILL_NAME`），或通过 `ecom-agent-bridge` profile 补丁覆盖任一字段。非 Windows 宿主会禁用随包提供的配置行。

Bridge 会使用 `agentDefaultModel` 中的当前 DSH 默认模型创建每个临时登录或报表 Agent。启动 profile 前，请配置可路由的默认模型。

当前 profile 必须提供 CUA，以及 `@deepseek-ai/dsh-tool-pwsh` 使用的 shell 服务。配置的登录 Skill 会先读取真实光标位置再执行拟人移动，因此 Bridge 在临时登录 Agent 中挂载这个官方工具。登录和报表 Agent 都保留 profile 的 CUA 工具，在首轮前切换到 `danger-full-access` 权限预设，并自动批准阻塞式审批问题。

### Bridge 方法

- `bridge.syncChromeTemplate` 校验调用方准备的模板标记，并只保留匹配的 `ready` 模板。
- `bridge.loginPlatform` 结束本机全部 `chrome.exe`，删除 Bridge 自有残留 profile，复制模板，启动一个可见 Chrome，并在临时 Agent 中运行配置的登录 Skill。
- `bridge.closeBrowser` 关闭该 `bridgeSessionId` 拥有的浏览器，等待退出并删除复制的 profile。`completed` 保留该 ID 供一次报表生成使用，`failed` 和 `cancelled` 则释放该交互以便恢复。没有浏览器时返回 `NO_ACTIVE_BROWSER`；其他活动交互或不可并发操作占用时返回 `BRIDGE_SESSION_BUSY`。
- `bridge.generateReport` 运行请求指定的 `skillName`，并向临时报表 Agent 提供请求指定的 `shopName`；它返回 `output/report.html`、`output/data.md` 和 `output/data.json` 的元数据。
- `bridge.cancelOperation` 通过单独的短连接取消匹配的登录或报表 Agent。只有匹配的活动操作会返回 `cancelled: true`；已经结束或不匹配的操作返回 `cancelled: false`，且不改写原结果。
- `bridge.resetSession` 取消活动的登录或报表并等待其结束，关闭 Bridge 拥有的 Chrome，删除复制的 profile，并恢复空闲状态。没有活动 Bridge 交互时返回 `reset: false`。清理失败会保留可重试的会话状态并返回稳定错误。

保持打开的浏览器会阻止同一 `bridgeSessionId` 再次登录或生成报表。报表生成不要求浏览器。`bridge.closeBrowser` 以 `completed` 成功关闭后，同一 ID 可执行一次报表生成；以 `failed` 或 `cancelled` 关闭后会释放该 ID，使恢复流程可以重试登录或报表生成。调用方不得在报表正常完成后复用该 ID，恢复时必须先用原 ID 完成重置再重新进入流程。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点击展开</summary>

Bridge 同一时间只拥有一个外部交互。运行时协调模板状态、Bridge 自有浏览器、当前临时 Agent、取消和清理；Named Pipe 层只认证调用方并校验按行分隔的请求。

登录和报表 Agent 选择相互独立的原生工具根，并保留 profile 提供的工具（包括 CUA）。登录 Agent 为读取指针位置挂载 `pwsh` 并注册 `bridge_login_result`；登录任务要求 CUA 通过 `cua.listApps()` 选中唯一运行中的 Chrome，不得再启动第二个实例。报表 Agent 另外注册受工作区限制的 `read`、`write` 和 `edit` 工具；报表任务消息会说明 `parameters.json`、`modules/<id>.json` 和 `{ ok, matched, data }` 包装结构，要求跳过 `data` 为空的模块，并在所有模块都为空时仍正常生成空报表。任务消息还要求先由同一模型生成三份产物，再按报表 Skill 明确指定的验证流程执行，只运行该 Skill 点名的验证命令，不搜索也不自行创建额外 verifier。该 Skill 声明的构建自检或验证流程通过即停止。每个临时 Agent 都以 `danger-full-access` 运行，并自动批准阻塞式审批问题，包括 CUA 应用访问和系统输入。Chrome 启动时不开放远程调试端点，并通过进程树终止关闭；Bridge 会重新读取并计算报表产物的哈希。

| 源码 | 职责 |
|---|---|
| [`src/server.ts`](src/server.ts) | Named Pipe 认证、1 MiB 分帧限制、发现文件发布和关闭清理 |
| [`src/bridge.ts`](src/bridge.ts) | 六个方法的状态机、取消、会话重置、Agent 编排和运行时释放 |
| [`src/chrome.ts`](src/chrome.ts) | 进程所有权、模板复制、可见启动、关闭和残留清理 |
| [`src/login-tools.ts`](src/login-tools.ts) | 登录工具、指针辅助、结果记录和取消 |
| [`src/auto-approval.ts`](src/auto-approval.ts) | 临时 Agent 的自动审批回答方 |
| [`src/report-tools.ts`](src/report-tools.ts), [`src/artifacts.ts`](src/artifacts.ts) | 工作区文件工具与固定产物校验 |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [架构](../../../docs/architecture.zh.md) — Cordis 组合与扩展点。
- [核心服务与 Agent 注册表](../../../docs/subsystems/core.zh.md) — 临时 Agent 创建、取消和释放。
- [Skill](../../../docs/subsystems/skills.zh.md) — 配置 Skill 的查找和面向模型的渲染。
- [工具](../../../docs/subsystems/tools.zh.md) — 作用域工具根与执行。

-----

<a id="model-experience"></a>
## 模型体验

### 临时 Agent 任务

#### 模型看到什么

配置的登录 Skill 或请求选择的报表 Skill 渲染为一个 `<skill_content>` 块，后面跟随包自有的任务消息。由于 CUA 登录 Skill 会以系统输入逐字输入凭据，登录消息列出平台键、登录 URL、账号和密码。报表消息说明所选店铺、`input.json`、`parameters.json`、`modules/<id>.json`、空模块规则以及三个必需的输出文件。它要求验证前由同一模型生成三份产物，只运行报表 Skill 点名的验证命令，禁止通过 CUA 或手工浏览器检查验证报表，并在该 Skill 声明的自检或验证流程通过后停止。

#### Token 影响

条件性：每次 Bridge 操作都会创建新的临时 Agent，因此选中的 Skill 和任务消息只在该操作期间消耗输入 token。工具调用和结果追加到该临时 Session，调用方无法读取。

#### KV Cache 影响

独立：每次操作都从空 Session 开始。配置 Skill、任务消息或可见工具 schema 的变化可能使新操作内部无法复用缓存，但不会改变普通用户 Session。

### 登录专用工具

#### 模型看到什么

已启用 profile 提供的 CUA 程序工具、供登录 Skill 读取光标位置的 `pwsh`，以及 `bridge_login_result`。profile 工具会被保留；不挂载 Playwright MCP，也不开放浏览器调试端点。

#### Token 影响

条件性：CUA 与 `pwsh` 工具 schema 只在登录 Agent 中可见。任务消息会把调用方提供的账号和密码带入该临时 Agent 及其 Session，结果调用只追加一个布尔结果。CUA 授权调用可能追加一个临时批准结果，但不会进入普通用户 Session。

#### KV Cache 影响

在临时登录 Agent 中每次工具调用后追加。下一次登录 Agent 的工具注册变化不会改写普通用户 Session。

### 报表专用工具

#### 模型看到什么

包自有的 `read`、`write` 和 `edit` schema，以及已启用 profile 的 CUA 程序工具和其他 profile 工具。通过包自有 `read` 的读取限于提供的工作区，通过 `write`/`edit` 的写入和编辑限于 `output/`。阻塞式审批（包括 CUA 应用访问和系统输入）会自动回答。

#### Token 影响

条件性：schema 只在报表 Agent 中可见。`read` 返回的文件内容和工具参数会追加到该临时 Session。

#### KV Cache 影响

在临时报表 Agent 中每次工具调用后追加。新的报表从新 Session 开始，不改变普通用户 Session 前缀。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- **仅限受控 Windows 主机** — 登录需要独占控制本机所有 `chrome.exe` 进程，调用方通过同用户 Windows Named Pipe 连接。
- **同一时间只能有一个提供 Bridge 服务的主机** — 当前用户的发现文件只指向一个进程，因此不能同时运行 Web 和 Desktop 的 Bridge 实例。
- **一次只处理一个交互** — Bridge 最多拥有一个活动 `bridgeSessionId` 和一个使用复制 profile 的 Chrome。
- **模板仍归调用方所有** — Bridge 校验同步的模板元数据，但不初始化、修复或修改模板或 Chrome 扩展。
- **无自动恢复** — Bridge 进程重启后不会恢复登录或报表操作；启动时会删除 Bridge 自有的残留进程和 profile。
- **临时 Agent 拥有完全权限** — 登录和报表 Agent 会在首轮前切换到 `danger-full-access`，并自动批准每个阻塞式审批问题。只能在受控机器上使用本 Bridge。
- **登录凭据会进入临时登录 Agent** — 配置的 CUA 登录 Skill 会以系统输入逐字输入调用方提供的凭据，因此这些凭据会进入该临时 Agent 的模型上下文和本地 Session 历史。
- **报表使用固定产物** — `output/report.html`、`output/data.md` 和 `output/data.json` 是唯一接受的三份报表输出。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
