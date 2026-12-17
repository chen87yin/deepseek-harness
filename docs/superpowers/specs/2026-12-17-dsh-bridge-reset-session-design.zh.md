# DSH Bridge 会话重置

[English](2026-12-17-dsh-bridge-reset-session-design.md) | 中文

## 意图

增加 `bridge.resetSession`，使本地调用方无需知道剩余的是登录、报表、浏览器还是关闭后保留的状态，就能让 Bridge 回到空闲状态。

## 约定

- 请求使用现有严格请求信封，`params` 为空对象。
- 结果为 `{ reset: boolean }`。`false` 表示没有活动的 Bridge 交互、浏览器或操作；`true` 表示重置工作已完成。
- 重置会取消活动的登录或报表操作并等待其结束，然后关闭 Bridge 拥有的 Chrome 并删除复制的 profile。
- 只有在取消和清理全部完成后，重置才把 Bridge 内存状态清除为空闲。
- 清理失败会保留现有浏览器和会话状态，供调用方重试。Chrome 和 profile 失败继续返回 `CHROME_CLOSE_FAILED` 和 `PROFILE_CLEANUP_FAILED`；其他重置失败返回 `BRIDGE_RESET_FAILED`。
- 重置运行期间，普通操作返回 `BRIDGE_SESSION_BUSY`。并发重置调用共享正在运行的操作。

## 实现

协议增加严格的空参数对象和结果类型。`BridgeRuntime` 用一个正在进行的重置 Promise 作为并发保护，复用现有活动操作的取消等待，保留浏览器直到 `closeSession` 成功，并且只在成功后清除状态。运行时释放会等待正在进行的重置完成，再判断是否仍需清理。

## 非目标

- 不增加新的 `bridgeSessionId` 参数，也不提供按会话选择性重置。
- 不增加 HTTP 传输，也不改变协议版本。
- 不跨进程重启恢复 Bridge 工作。
