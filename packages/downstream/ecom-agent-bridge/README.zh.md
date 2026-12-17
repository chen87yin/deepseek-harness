---
description: "通过经过认证的 Windows Named Pipe，为同机应用执行本地 Chrome 登录和报表生成。"
kind: "package-reference"
---

# @deepseek-ai/dsh-ecom-agent-bridge

[English](README.md) | 中文

## 概述

使用此包可以让同机 Windows 应用通过经过认证的 Named Pipe 请求 Chrome 模板校验、平台登录、浏览器生命周期管理和报表生成。桥接服务会保留登录 Chrome 供调用方继续使用，并在不启动浏览器的情况下执行报表生成。它面向专用受控 Windows 机器，并在每次登录前结束本机全部 Chrome 进程。它不初始化模板、不连接扩展、不访问业务服务，也不保存调用方业务状态。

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

在同时提供 DSH Agent 和 Skill 服务的受控主机上显式挂载此包。

### 适用场景

当本地 Windows 调用方需要把 Chrome 登录和报表生成交给 DSH，同时继续拥有任务、上传和业务数据时，选择此包。它不是通用远程自动化服务：调用方使用同用户 Named Pipe，准备 Chrome 模板，并提供配置的登录和报表 Skill。

### 最小配置

所有字段均为必填项，路径会在对应操作使用路径前完成校验。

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
    reportSkillName: 'report-generation'
```

生成的[配置目录](../../../docs/config-catalog.zh.md#deepseek-aidsh-ecom-agent-bridge)是所有可接受字段的权威来源。

Bridge 会使用 `agentDefaultModel` 中的当前 DSH 默认模型创建每个临时登录或报表 Agent。启动 profile 前，请配置可路由的默认模型。

### Bridge 方法

- `bridge.syncChromeTemplate` 校验调用方准备的模板标记，并只保留匹配的 `ready` 模板。
- `bridge.loginPlatform` 结束本机全部 `chrome.exe`，删除 Bridge 自有残留 profile，复制模板，启动一个可见 Chrome，并在临时 Agent 中运行配置的登录 Skill。
- `bridge.closeBrowser` 关闭该 `bridgeSessionId` 拥有的浏览器，等待退出并删除复制的 profile。`completed` 保留该 ID 供一次报表生成使用，`failed` 和 `cancelled` 则释放该交互以便恢复。没有浏览器时返回 `NO_ACTIVE_BROWSER`；其他活动交互或不可并发操作占用时返回 `BRIDGE_SESSION_BUSY`。
- `bridge.generateReport` 在工作区受限的临时 Agent 中运行配置的报表 Skill，并返回 `output/report.html`、`output/data.md` 和 `output/data.json` 的元数据。
- `bridge.cancelOperation` 通过单独的短连接取消匹配的登录或报表 Agent。只有匹配的活动操作会返回 `cancelled: true`；已经结束或不匹配的操作返回 `cancelled: false`，且不改写原结果。

保持打开的浏览器会阻止同一 `bridgeSessionId` 再次登录或生成报表。报表生成不要求浏览器。`bridge.closeBrowser` 以 `completed` 成功关闭后，同一 ID 可执行一次报表生成；以 `failed` 或 `cancelled` 关闭后会释放该 ID，使恢复流程可以重试登录或报表生成。调用方不得在报表正常完成后复用该 ID，恢复时必须先用原 ID 完成重置再重新进入流程。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点击展开</summary>

Bridge 同一时间只拥有一个外部交互。运行时协调模板状态、Bridge 自有浏览器、当前临时 Agent、取消和清理；Named Pipe 层只认证调用方并校验按行分隔的请求。

登录和报表 Agent 获得相互隔离的工具根。登录 Agent 可以使用附加到精确复制 profile CDP 端点的 Playwright MCP、Host 侧凭据填入工具和登录结果工具。报表 Agent 只获得受工作区限制的 `read`、`write` 和 `edit` 工具；Bridge 会重新读取并计算其输出的哈希。

| 源码 | 职责 |
|---|---|
| [`src/server.ts`](src/server.ts) | Named Pipe 认证、1 MiB 分帧限制、发现文件发布和关闭清理 |
| [`src/bridge.ts`](src/bridge.ts) | 五个方法的状态机、取消、Agent 编排和运行时释放 |
| [`src/chrome.ts`](src/chrome.ts), [`src/cdp.ts`](src/cdp.ts) | 进程所有权、模板复制、可见启动、CDP 就绪、关闭和残留清理 |
| [`src/login-tools.ts`](src/login-tools.ts), [`src/credentials.ts`](src/credentials.ts) | 绑定端点的浏览器工具和 Host 内存凭据 |
| [`src/report-tools.ts`](src/report-tools.ts), [`src/artifacts.ts`](src/artifacts.ts) | 工作区限制与固定产物校验 |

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

配置的登录或报表 Skill 渲染为一个 `<skill_content>` 块，后面跟随包自有的任务消息。登录消息列出平台键、登录 URL 和账号，但不包含密码；报表消息说明三个必需的输出文件。

#### Token 影响

条件性：每次 Bridge 操作都会创建新的临时 Agent，因此选中的 Skill 和任务消息只在该操作期间消耗输入 token。工具调用和结果追加到该临时 Session，调用方无法读取。

#### KV Cache 影响

独立：每次操作都从空 Session 开始。配置 Skill、任务消息或可见工具 schema 的变化可能使新操作内部无法复用缓存，但不会改变普通用户 Session。

### 登录专用工具

#### 模型看到什么

绑定到 Bridge CDP 端点的已挂载 Playwright MCP schema，以及 `bridge_login_fill` 和 `bridge_login_result`。`bridge_login_fill` 接受平台和 CSS 选择器参数，只返回是否填入和提交；凭据从不进入参数或结果。

#### Token 影响

条件性：schema 只在登录 Agent 中可见。成功的填入和结果调用会把其参数与布尔结果追加到临时 Session；配置的凭据保留在 Host 内存中。

#### KV Cache 影响

在临时登录 Agent 中每次工具调用后追加。下一次登录 Agent 的工具注册变化不会改写普通用户 Session。

### 报表专用工具

#### 模型看到什么

包自有的 `read`、`write` 和 `edit` schema。读取限于提供的工作区，写入和编辑限于 `output/`。

#### Token 影响

条件性：schema 只在报表 Agent 中可见。`read` 返回的文件内容和工具参数会追加到该临时 Session。

#### KV Cache 影响

在临时报表 Agent 中每次工具调用后追加。新的报表从新 Session 开始，不改变普通用户 Session 前缀。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- **仅限受控 Windows 主机** — 登录需要独占控制本机所有 `chrome.exe` 进程，调用方通过同用户 Windows Named Pipe 连接。
- **一次只处理一个交互** — Bridge 最多拥有一个活动 `bridgeSessionId` 和一个使用复制 profile 的 Chrome。
- **模板仍归调用方所有** — Bridge 校验同步的模板元数据，但不初始化、修复或修改模板或 Chrome 扩展。
- **无自动恢复** — Bridge 进程重启后不会恢复登录或报表操作；启动时会删除 Bridge 自有的残留进程和 profile。
- **报表使用固定产物** — `output/report.html`、`output/data.md` 和 `output/data.json` 是唯一接受的三份报表输出。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
