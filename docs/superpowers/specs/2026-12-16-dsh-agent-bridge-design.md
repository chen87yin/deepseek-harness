# DSH Agent Bridge 功能设计

> 状态：设计稿，尚未实现。

## 1. 定位

DSH Agent Bridge 是 DSH 提供的一个本机服务。它把 DSH 的浏览器控制能力和 Agent/Skill 能力提供给同机调用方，调用方通过本地控制协议请求：

- 同步 Chrome 模板信息。
- 使用模板启动会话浏览器并调用平台登录 Skill。
- 保持或关闭会话浏览器。
- 调用报表生成 Skill/Agent。
- 取消正在执行的登录或报表生成操作。

Bridge 只管理自己拥有的浏览器、会话 profile、Agent Session 和输出文件。它不保存调用方的业务状态，也不访问不属于这些对象的业务服务或数据。

## 2. 功能范围

### 2.1 提供的能力

- 启动本地认证 Named Pipe Server，接受调用方的同步请求。
- 校验调用方提供的 Chrome 模板描述。
- 为一次浏览器会话复制模板、启动唯一 Chrome、调用平台登录 Skill，并在登录完成后保持浏览器打开。
- 在调用方请求关闭时结束 Chrome 并删除会话 profile。
- 在指定工作区调用报表生成 Skill/Agent，返回三个输出文件的元数据。
- 取消当前会话的登录或报表生成操作。

### 2.2 不负责的内容

- 不初始化或修改 Chrome 模板；模板由调用方准备并通过同步接口告知 Bridge。
- 不连接 Chrome 扩展，不处理扩展消息或业务数据采集。
- 不访问外部业务服务，不接受调用方认证凭据或文件传输凭据。
- 不决定调用方的业务结果，也不处理 Bridge 输出文件之外的流程。
- 不实现平台登录 Skill 或报表生成 Skill 的内部业务规则。
- 不设计多调用方、多活跃会话或跨进程自动恢复。

## 3. 术语

| 术语 | 含义 |
|---|---|
| 模板 | 已安装目标浏览器扩展、未访问业务平台的干净 Chrome `user-data-dir` |
| 模板描述 | 模板路径、扩展 ID、版本和浏览器版本的只读元数据 |
| 浏览器会话 | Bridge 从一个模板复制出的会话 profile 和对应 Chrome 进程 |
| `bridgeSessionId` | 调用方生成的不透明会话标识，用于关联一次登录、浏览器、报表生成和取消请求 |
| Agent Session | Bridge 为一次平台登录或报表生成创建的受限 DSH Session |
| 工作区 | 调用方提供的报表输入目录和 Bridge 写入结果的 `output` 目录 |

## 4. 对外接口

### 4.1 方法命名

所有对外方法统一使用 `bridge.<动词><对象>` 格式：

| 方法 | 用途 |
|---|---|
| `bridge.syncChromeTemplate` | 同步或使 Chrome 模板状态失效 |
| `bridge.loginPlatform` | 启动会话浏览器并调用平台登录 Skill |
| `bridge.closeBrowser` | 关闭会话浏览器并删除会话 profile |
| `bridge.generateReport` | 调用报表生成 Skill/Agent |
| `bridge.cancelOperation` | 取消当前的登录或报表生成操作 |
| `bridge.resetSession` | 取消当前操作、关闭 Bridge 拥有的浏览器并清空会话状态 |

方法参数中的 `bridgeSessionId` 是不透明字符串。Bridge 不解析其中的业务含义，也不把它直接用作 DSH 内部 Agent Session 的 ID。

### 4.2 本地传输

DSH Bridge 启动时创建当前 Windows 用户可访问的 Named Pipe Server：

```text
\\.\pipe\dsh-ecom-agent-bridge-<随机ID>
```

同时原子写入发现文件：

```text
%LOCALAPPDATA%\ecom-chrom-bridge\dsh-bridge.json
```

发现文件包含：

```json
{
  "protocolVersion": 1,
  "pipeName": "\\\\.\\pipe\\dsh-ecom-agent-bridge-<随机ID>",
  "authToken": "<随机Token>",
  "pid": 1234,
  "startedAt": "2026-12-16T10:00:00.000Z"
}
```

调用方连接 Named Pipe 后发送一次认证消息：

```json
{
  "type": "bridge.hello",
  "protocolVersion": 1,
  "role": "caller",
  "authToken": "<token>"
}
```

认证成功后使用按行分隔的 JSON 发送请求：

```json
{
  "type": "request",
  "requestId": "UUID",
  "method": "bridge.loginPlatform",
  "params": {}
}
```

成功响应：

```json
{
  "type": "response",
  "requestId": "UUID",
  "ok": true,
  "result": {}
}
```

错误响应：

```json
{
  "type": "response",
  "requestId": "UUID",
  "ok": false,
  "error": {
    "code": "TEMPLATE_NOT_READY",
    "message": "Chrome template has not been synchronized"
  }
}
```

认证失败或消息格式无效时直接关闭连接。单条消息最大 1 MiB。

### 4.3 单调用方规则

- Bridge 同一时间只接受一个活动 `bridgeSessionId`。
- 调用方顺序调用方法；除取消外，不并发发起第二个业务操作。
- 取消操作使用另一条短连接调用 `bridge.cancelOperation`。
- 重置操作可以使用另一条短连接调用 `bridge.resetSession`；重置执行期间拒绝其他业务方法，同时到达的重置请求共享同一次清理。
- 同一时间只允许一个会话 Chrome。Bridge 接收到另一个 `bridgeSessionId`的登录请求时拒绝该请求，不关闭当前浏览器。

### 4.4 `bridgeSessionId` 生命周期

`bridgeSessionId` 表示调用方的一次完整 Bridge 交互，不代表 DSH Agent Session。

- 调用 `bridge.loginPlatform` 后，该 ID 拥有正在登录或保持打开的浏览器。登录成功返回后，只要浏览器仍打开，该 ID 仍为活动状态。
- 浏览器打开期间，同一个 ID 不能再调用 `bridge.loginPlatform`，也不能调用 `bridge.generateReport`。
- `bridge.closeBrowser` 使用 `reason:"completed"` 成功后，该 ID 不再拥有浏览器，但仍可用于调用一次 `bridge.generateReport`。
- `bridge.closeBrowser` 使用 `reason:"failed"` 或 `reason:"cancelled"` 成功后，当前 Bridge 交互结束并回到空闲态，调用方可以在恢复任务时继续使用同一个 `bridgeSessionId` 重新执行登录或报表生成。
- 如果本次不需要浏览器登录，调用方可以直接使用一个新的 `bridgeSessionId` 调用 `bridge.generateReport`。
- 正常流程中，`bridge.generateReport` 返回后该 `bridgeSessionId` 不再复用。调用方恢复中断任务时，必须先用原 ID 完成取消和失败关闭，再重新进入流程。
- 恢复时，`bridge.cancelOperation` 返回 `cancelled:false` 和 `bridge.closeBrowser` 返回 `NO_ACTIVE_BROWSER` 表示对应遗留操作或浏览器已经不存在，同样算完成重置。
- `bridge.resetSession` 可以清空当前操作、浏览器或 `completed` 关闭后保留的交互，不需要提供 `bridgeSessionId`。

登录和报表生成各自创建的 DSH Agent Session 使用独立生成的内部 `SessionId`，与外部 `bridgeSessionId` 分开保存。

## 5. 方法定义

### 5.1 `bridge.syncChromeTemplate`

调用方在模板首次初始化、重新初始化、模板失效、删除或失败后调用。

请求：

```json
{
  "state": "ready",
  "templateDirectory": "C:\\Users\\<user>\\AppData\\Local\\ecom-chrom-bridge\\chrome-template",
  "extensionId": "dlioojcceacbffnbinpchecondjfkaje",
  "extensionVersion": "0.1.0",
  "chromeVersion": "147.0.7727.56",
  "initializedAt": "2026-12-16T10:00:00.000Z",
  "reason": null
}
```

`state` 使用：

- `ready`
- `not_initialized`
- `stale`
- `error`

`ready` 时，Bridge 校验：

- `templateDirectory` 是绝对路径，并位于配置允许的模板根目录下。
- 模板目录和模板标记文件存在。
- 模板中的扩展 ID 与本 Bridge 配置的扩展 ID 一致。
- 模板目录不是 Bridge 当前会话 profile。

校验成功后，Bridge 只保存模板路径和描述，不复制模板。收到非 `ready` 状态或校验失败时，Bridge 清除可用模板状态。

响应：

```json
{
  "accepted": true,
  "state": "ready"
}
```

### 5.2 `bridge.loginPlatform`

使用当前模板准备会话浏览器，调用现有平台登录 Skill，并在登录完成后保持浏览器打开。

请求：

```json
{
  "bridgeSessionId": "调用方生成的会话标识",
  "loginProfiles": [
    {
      "platform": "TAOBAO",
      "loginUrl": "https://example.test/login",
      "loginAccount": "account",
      "loginPassword": "secret"
    }
  ]
}
```

`loginProfiles` 包含本次会话需要登录的多个平台，每个平台仍只有一个账号。

Bridge 执行顺序：

1. 检查当前模板状态是 `ready`。
2. 检查没有其他活动 `bridgeSessionId` 正在登录、持有浏览器或生成报表。
3. 结束本机所有 Chrome 进程并等待全部退出，作为受控机器的启动前置条件。
4. 从模板复制会话 profile。
5. 启动唯一且可见的 Chrome，使用会话 profile 作为 `--user-data-dir`，不开放远程调试端口。
6. 按第 6.3 节的 DSH Agent 绑定创建受限登录 Agent Session，调用配置的平台登录 Skill。
7. 为临时登录 Agent 选择原生工具根，保留已启用 profile 提供的 CUA 和其他工具，并挂载登录 Skill 读取指针位置所需的 `pwsh`。登录 Skill 必须先通过 `cua.listApps()` 绑定唯一运行中的 Bridge Chrome；找不到运行实例时失败，不得用 `cua.getApp` 或 `launch()` 再启动浏览器。登录 Skill 不使用 Playwright MCP、browser DevTools 或 CDP。
8. 将本次登录平台的账号和密码放入当前临时 Agent 的任务消息，因为配置的 CUA 登录 Skill 会以系统输入逐字输入凭据。凭据由此进入临时 Agent 的模型上下文和本地 Session 历史；Bridge 不另行保存密码或把密码写入错误响应和新增日志。
9. 临时 Agent 在首轮前切换到 `danger-full-access` 权限预设，并自动批准所有阻塞式审批问题，包括 CUA 应用访问和系统输入。
10. 等待登录 Skill 返回成功。
11. 释放临时登录 Agent、工具和一次性操作上下文。
12. 保持浏览器和会话 profile 打开，返回成功结果。

响应：

```json
{
  "loginSucceeded": true,
  "browserKeptOpen": true
}
```

浏览器由 Bridge 服务实例拥有，不由登录 Agent Session 拥有。登录 Session结束不能关闭浏览器。

### 5.3 `bridge.closeBrowser`

调用方确认浏览器不再需要后调用。

请求：

```json
{
  "bridgeSessionId": "调用方生成的会话标识",
  "reason": "completed"
}
```

`reason` 使用：

- `completed`：正常取数完成，关闭后保留 `bridgeSessionId` 供后续一次 `bridge.generateReport`。
- `failed` 或 `cancelled`：失败或取消清理，关闭后释放当前 Bridge 交互，使同一 ID 可用于恢复重试。

Bridge 执行顺序：

1. 确认浏览器属于该 `bridgeSessionId`。没有该 ID 的打开浏览器时返回 `NO_ACTIVE_BROWSER`，不得返回 `BRIDGE_SESSION_BUSY`。
2. 结束 Bridge 拥有的 Chrome 进程树。
3. 等待 Chrome 进程全部退出。
4. 删除会话 profile。
5. 清除活动浏览器会话。

响应：

```json
{
  "closed": true,
  "profileRemoved": true
}
```

删除会话 profile 失败时返回 `PROFILE_CLEANUP_FAILED`，不能报告完整成功。本方法只关闭该 `bridgeSessionId` 拥有的浏览器，不影响其他 Bridge 会话。`reason:"completed"` 时保留该 ID 用于后续报表生成；`reason:"failed"` 或 `reason:"cancelled"` 时释放当前交互。

### 5.4 `bridge.generateReport`

在调用方提供的工作区中调用报表生成 Skill/Agent。

请求：

```json
{
  "bridgeSessionId": "调用方生成的会话标识",
  "workspaceDirectory": "C:\\Users\\<user>\\AppData\\Local\\ecom-chrom-bridge\\jobs\\1234567890\\attempt-1",
  "skillName": "调用方为本次报表选择的 Skill 名称",
  "shopName": "本次报表对应的店铺名称"
}
```

`bridge.generateReport` 不要求此前执行过 `bridge.loginPlatform`，但同一个`bridgeSessionId` 不能仍有打开的浏览器；存在打开的浏览器时返回`BROWSER_STILL_OPEN`。使用同一个 `bridgeSessionId` 时，调用方必须先完成`bridge.closeBrowser`。

`workspaceDirectory` 必须位于 Bridge 配置允许的工作区根目录下。`skillName` 必须是当前 profile 中可用的 kebab-case Skill 名称；`shopName` 必须是非空店铺名称。Bridge 按请求选择 Skill，并把店铺名称提供给本次报表 Agent，不在部署配置中固定报表 Skill 或店铺。工作区输入：

```text
input.json
parameters.json
modules/<moduleId>.json
output/
```

Bridge 按第 6.3 节的 DSH Agent 绑定创建一个受限报表生成 Agent Session：

- 只允许读取本次工作区并写入 `output`。
- 可以调用报表生成 Skill。
- 不包含平台登录 Skill 或浏览器控制工具。
- 不接收账号密码或调用方认证信息。

输出固定为：

```text
output/report.html
output/data.md
output/data.json
```

响应：

```json
{
  "artifacts": [
    {
      "type": "HTML",
      "path": "output/report.html",
      "contentType": "text/html",
      "sizeBytes": 12345,
      "sha256": "..."
    },
    {
      "type": "MARKDOWN",
      "path": "output/data.md",
      "contentType": "text/markdown",
      "sizeBytes": 2345,
      "sha256": "..."
    },
    {
      "type": "JSON",
      "path": "output/data.json",
      "contentType": "application/json",
      "sizeBytes": 3456,
      "sha256": "..."
    }
  ]
}
```

Bridge 只返回工作区内的相对路径、大小和摘要，不处理这些文件后续如何被调用方使用。

### 5.5 `bridge.cancelOperation`

调用方主动取消正在执行的登录或报表生成时调用。

请求：

```json
{
  "bridgeSessionId": "调用方生成的会话标识",
  "target": "login",
  "reason": "USER_CANCELLED"
}
```

`target` 使用：

- `login`：中止当前登录 Agent Session，清除内存中的登录信息，不关闭浏览器。
- `report`：中止当前报表生成 Agent Session，不把未完成文件作为成功结果。

取消登录后，调用方仍需调用 `bridge.closeBrowser` 清理会话浏览器和 profile。

响应：

```json
{
  "cancelled": true
}
```

取消竞态规则：

- 如果取消请求到达时，匹配的登录或报表操作仍在运行，取消生效。Bridge 请求对应 Agent 取消并等待收敛，原长请求返回 `LOGIN_CANCELLED` 或 `REPORT_CANCELLED`，取消请求返回 `cancelled:true`。
- 如果原操作已经成功或失败，或者当前没有匹配的 `bridgeSessionId + target` 操作，取消请求返回 `cancelled:false`，不改变已经确定的结果。
- 不再为“没有可取消操作”单独返回错误。调用方必须根据 `cancelled` 和原长请求结果决定后续动作。
- 如果取消请求本身因连接失败没有返回，调用方不能假定取消成功；应在原操作收敛后继续执行浏览器关闭或任务失败处理。

### 5.6 `bridge.resetSession`

调用方需要把 Bridge 恢复到空闲状态时调用，不提交 `bridgeSessionId`。

请求参数：

```json
{}
```

无活动登录、报表、浏览器或保留交互时响应：

```json
{
  "reset": false
}
```

完成清理后响应：

```json
{
  "reset": true
}
```

- `completed` 关闭浏览器后仍保留的交互属于活动会话，重置会清空它并返回 `reset:true`。
- 有活动的登录或报表操作时，Bridge 先请求取消并等待原操作结算，再关闭 Bridge 拥有的 Chrome 并删除复制的 profile。
- 重置期间其他业务方法返回 `BRIDGE_SESSION_BUSY`；并发到达的重置请求共享同一次清理。
- 只有取消和清理全部成功后才清除浏览器所有权和内存状态。Chrome 关闭或 profile 删除失败时保留可重试状态，分别返回 `CHROME_CLOSE_FAILED` 或 `PROFILE_CLEANUP_FAILED`；其他无法安全完成重置的异常返回 `BRIDGE_RESET_FAILED`。

## 6. 浏览器会话生命周期

### 6.1 模板复制

会话 profile 目录由 Bridge 管理，例如：

```text
%LOCALAPPDATA%\DeepSeek Harness\ecom-agent-bridge\tasks\<sha256(bridgeSessionId)>\profile
```

外部 `bridgeSessionId` 是不透明字符串，可以包含 `:` 等非文件系统安全字符。Bridge 不得把原始 ID 直接用作目录名，必须使用固定长度哈希或等效的安全编码。

每次 `bridge.loginPlatform` 都从模板复制出新的会话 profile。Bridge 不修改模板，也不在两个会话之间复用会话 profile。

### 6.2 唯一 Chrome

本 Bridge 部署在专用受控机器上。开始会话浏览器前，Bridge 会主动结束本机所有 `chrome.exe` 进程并等待全部退出。这是保证只存在一个 Chrome 实例的机器级前置条件，不表示 Bridge 接管或管理这些原有浏览器。任务执行期间调用方不再启动其他 Chrome。

开始会话浏览器前：

1. 获取 Bridge 内唯一的浏览器会话槽位。
2. 结束本机所有 Chrome 进程。
3. 等待全部 Chrome 进程退出。
4. 使用会话 profile 启动一个可见 Chrome。
5. 等待操作系统确认 Chrome 进程已经启动。

浏览器打开后一直保留，直到调用方调用 `bridge.closeBrowser`、用户取消后清理，或 DSH Bridge 正常退出。

`bridge.closeBrowser` 和异常退出清理只处理 Bridge 自己启动的会话 Chrome和会话 profile，不再执行“结束所有 Chrome”。

### 6.3 DSH Agent 与 Skill 绑定

Bridge 配置包含：

- `loginSkillName`：已存在的平台登录 Skill 名称。

登录和报表生成分别通过 DSH 的既有 Agent 接口执行：

1. Bridge 为当前操作生成独立的内部 DSH `SessionId`，例如 `bridge:<bridgeSessionId>:login:<随机ID>`。该 ID 与调用方提供的 `bridgeSessionId` 分开保存，不通过本地协议返回。
2. Bridge 调用 `ctx.agents.create({ sessionId: dshSessionId, setup })` 创建新的 Agent，获得包含 `agent` 和 `dispose()` 的 `AgentHandle`。
3. `setup` 为当前 Agent 限制可用工具：
   - 登录 Agent 选择原生工具根，保留 profile 提供的 CUA 和其他工具，挂载当前登录 Skill 读取指针位置所需的 `pwsh`，并注册登录结果工具。
   - 报表生成 Agent 选择原生工具根，保留 profile 提供的 CUA 和其他工具，并注册工作区受限的 `read`、`write`、`edit` 工具。任务消息说明工作区输入结构和空模块处理规则，要求同一模型先生成三份产物，再遵循报表 Skill 明确命名的验证流程；只运行该 Skill 点名的验证命令，不搜索也不自行创建额外 verifier。需要浏览器检查时，不以 CUA 或手工浏览器检查代替 Skill 命名的验证命令，并在自检或验证通过后停止。
4. Bridge 对登录操作使用 `loginSkillName`，对报表生成操作使用请求中的 `skillName`；通过 `ctx.skills.get(skillName, { cwd })` 取得 Skill 定义，并用 `renderSkillContent` 渲染为 Agent 输入，不把 Skill 名称交给模型自行猜测。
5. Bridge 通过 `agent.followup(userMessage)` 提交执行任务，等待`agent.whenIdle()` 收敛。
6. 用户取消时调用 `agent.cancel({ kind: "user" })` 并等待收敛。
7. 无论成功、失败还是取消，Bridge 都在 `finally` 中调用`handle.dispose()`，移除本次 Agent 和内部 Session。

登录和报表生成使用不同的 Agent 和内部 Session，不复用调用方可见的普通会话。

### 6.4 Agent Session 约束

- 登录和报表生成分别创建独立的受限 Agent Session。
- Bridge 拥有浏览器、会话 profile 和输出目录；Agent Session 只执行当前 Skill 调用。
- Session 结束或取消不改变调用方的业务状态。
- Bridge 不把调用方认证 token 交给 Agent Session。
- 登录账号和密码会进入临时登录 Agent 的任务消息和本地 Session 历史，不会进入 Bridge 错误响应、报表 Agent 或调用方认证信息。
- 登录和报表临时 Agent 在首轮前切换到 `danger-full-access`，并自动批准所有阻塞式审批问题。

## 7. 错误模型

| 错误码 | 含义 |
|---|---|
| `TEMPLATE_NOT_READY` | 没有可用的已同步模板 |
| `TEMPLATE_INVALID` | 模板路径或标记校验失败 |
| `BRIDGE_SESSION_BUSY` | 当前已有其他 `bridgeSessionId` 或正在执行不能并发进入的操作 |
| `NO_ACTIVE_BROWSER` | 当前 `bridgeSessionId` 没有打开的浏览器可供关闭 |
| `BROWSER_STILL_OPEN` | 同一 `bridgeSessionId` 的浏览器尚未关闭，不能生成报表 |
| `CHROME_CLOSE_FAILED` | 无法结束已有 Chrome |
| `CHROME_LAUNCH_FAILED` | 无法启动会话 Chrome |
| `LOGIN_FAILED` | 平台登录未成功 |
| `LOGIN_CANCELLED` | 登录被调用方取消 |
| `PROFILE_CLEANUP_FAILED` | 会话 profile 未删除 |
| `REPORT_GENERATION_FAILED` | 报表生成未产出合格文件 |
| `REPORT_CANCELLED` | 报表生成被调用方取消 |
| `INVALID_WORKSPACE` | 工作区路径越界或输入不完整 |
| `BRIDGE_RESET_FAILED` | Bridge 会话无法安全完成重置 |

错误响应不得包含密码、认证 token 或凭据值。

## 8. 清理规则

Bridge 的任务 profile 根目录只保存 Bridge 自己创建的会话 profile。根目录内不属于当前活动 `bridgeSessionId` 的目录都视为残留，可以删除。

- 调用方完成使用浏览器后，Bridge 通过 `bridge.closeBrowser` 关闭 Chrome、等待退出并删除会话 profile。即使 Chrome 已经自行退出，仍必须删除该 profile。
- 用户取消登录时先由 `bridge.cancelOperation` 停止 Agent，再由调用方调用`bridge.closeBrowser`。
- 调用 `bridge.resetSession` 时，先等待活动操作结束，再关闭 Bridge 拥有的 Chrome 并删除复制 profile；失败时不得提前报告空闲。
- DSH Bridge 正常退出时，关闭自己拥有的会话 Chrome 并删除会话 profile。
- 每次 DSH Bridge 启动并开始接受调用前，扫描自己的任务 profile 根目录：
  1. 查找命令参数引用该根目录内 profile 的 Chrome 进程。
  2. 只结束这些 Bridge 启动的 Chrome 进程。
  3. 删除该根目录下全部残留会话 profile。
  4. 不处理其他路径或其他 Chrome profile。
- 每次 `bridge.loginPlatform` 在结束全部 Chrome 并确认没有活动会话后、创建新 profile 前，也执行一次任务 profile 根目录清理。这样即使 DSH Bridge 没有重启，上一次 Chrome 崩溃、清理失败或 Worker 异常退出留下的 profile 也会在下一次登录前删除。
- Worker 崩溃而 DSH Bridge 仍运行时，Bridge 无法区分 Worker 是暂时等待还是已经退出，因此不增加定时检测。该会话浏览器和 profile 在 Worker恢复后由 `bridge.closeBrowser` 清理，或者在下一次登录或 Bridge 重启时统一清理。
- Bridge 不保存调用方业务状态，不在重启后自动恢复未完成的登录或报表操作。

## 9. 实现落点

DSH 侧新增 downstream 插件：

```text
packages/downstream/ecom-agent-bridge/
```

主要组成：

- 本地 Named Pipe Server 和消息校验。
- 模板同步与路径校验。
- Chrome 进程、模板复制和会话 profile 清理。
- 临时 Agent 的完全权限、自动审批和输入传递。
- 报表生成 Agent Session 和产物元数据检查。
- 当前操作取消。
- Bridge 会话重置和失败状态保留。

Chrome 可执行路径、模板根目录、会话 profile 根目录和工作区根目录通过插件配置校验后解析。

## 10. 验收标准

- 六个对外方法统一使用 `bridge.<动词><对象>` 命名。
- 调用方可同步模板状态；只有 `ready` 且校验成功后才能启动浏览器。
- `bridge.loginPlatform` 结束本机全部 Chrome，复制模板，只启动一个不开放远程调试端口的 Chrome，并让平台登录 Skill 先通过 `cua.listApps()` 绑定这个运行中的 Chrome，再只通过 CUA 操作它；不得使用 Playwright MCP、browser DevTools 或 CDP，也不得自行启动第二个浏览器。
- 登录成功后浏览器保持打开，登录 Agent Session 结束不关闭浏览器。
- 账号密码只进入临时登录 Agent 的任务消息和本地 Session 历史；错误响应和新增日志不包含密码。
- `bridge.closeBrowser` 关闭 Chrome、删除会话 profile 后才返回成功。
- 当前 ID 没有浏览器时，`bridge.closeBrowser` 返回 `NO_ACTIVE_BROWSER`；只有其他会话占用时才返回 `BRIDGE_SESSION_BUSY`。
- Bridge 启动时、以及每次 `bridge.loginPlatform` 创建新 profile 前，都能清除自己任务根目录下遗留的 Chrome 进程和会话 profile。
- `bridge.generateReport` 使用请求指定的 `skillName`、`shopName` 和工作区生成约定的三个输出文件；Bridge 不向报表 Agent 注入调用方认证信息，并重新校验产物。
- `bridge.generateReport` 的任务消息明确区分 `input.json` 配置、`parameters.json` 参数和 `modules/<id>.json` 模块数据；空模块跳过分析，所有模块都为空时仍成功生成空报表。任务消息还要求同一模型先生成三份产物，只运行报表 Skill 点名的验证命令，并在该 Skill 声明的自检或验证流程通过后停止。
- `bridge.cancelOperation` 对匹配的活动操作返回 `cancelled:true`；对已经结束或不匹配的操作返回 `cancelled:false`，不改写原结果。
- `bridge.resetSession` 在无活动会话时返回 `reset:false`；有活动会话时等待取消和清理完成并返回 `reset:true`；清理失败保留状态并返回稳定错误。
- 会话 profile 目录使用 `bridgeSessionId` 的哈希，不直接拼接外部 ID。
- 临时登录和报表 Agent 使用 `danger-full-access` 并保留 profile 工具；阻塞式审批由临时 Agent 自动批准。
