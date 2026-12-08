# Agent Note: 企业 OIDC 桌面认证协议

Status: proposed

[English](2026-11-17-enterprise-oidc-desktop-authentication.md) | 中文

## 问题

DSH Desktop 要求在用户进入工作区前完成强制企业登录。当前 DeepSeek 账号提供方获取的是可选的 DeepSeek Platform 授权，而模型 API Key 或欢迎页的稍后配置操作也可以让用户进入。它的账号 token 还会提供 DeepSeek 账号模型路由。企业部署改为让所有客户使用一个统一 OIDC IdP，将应用登录与模型访问分开，并按租户和账户隔离后台数据与本地数据。

## 提案

新增一个企业 OIDC Provider，并把其已认证会话作为桌面进入工作区的唯一凭据。该提供方通过系统浏览器和临时回环回调执行带 PKCE 的 Authorization Code 流程。经验证的 ID Token 提供 `sub`，它同时是全局唯一且不会重复使用的业务用户 ID。独立的 `tenant_id` claim 标识数据分区。一个租户可以包含多个账户，一个账户只属于一个租户。

提供方将 access token 和 refresh token 保持在 Host 内，只向 renderer 暴露不含凭据的账号状态；刷新会话时不得改变身份或租户；刷新失败时返回企业登录。它不提供模型凭据。模型 API Key 或模型网关凭据保持独立配置。

客户端只支持一个 issuer 和一个 OIDC Provider，不新增通用多 Provider 注册框架、租户选择器或应用内账号切换。用户需要使用另一个账户时退出登录，再重新完成登录。

服务端端点、claims、token、刷新、撤销、租户授权、持久化和 Java 接受标准由 [Java 后端协议](2026-11-18-enterprise-oidc-java-backend-protocol.zh.md)负责。

## 桌面授权流程

Host 在 `127.0.0.1` 的随机端口绑定临时监听器，并启动一个本地登录尝试。它创建 `state`、`nonce` 和 PKCE verifier，通过系统浏览器引导用户，并且只接受精确监听 authority 上的 `GET /oauth/callback`。

回调在兑换前验证唯一的 `state` 值和授权码。Host 随后通过服务端契约验证 ID Token 与 UserInfo 的 subject 和 tenant，把返回的 access token 与 refresh token 保存到凭据存储，并只向 renderer 发布安全账户状态。

监听器只在活动尝试期间存在，并在成功、失败、取消、过期或提供方释放后删除。关闭欢迎窗口或取消登录会中止未完成的兑换并丢弃迟到结果。

一个账户最多同时执行一次刷新。改变 `sub` 或 `tenant_id` 的刷新会明确失败，而不是替换活动账户。明确刷新拒绝会删除本地会话，并让应用返回企业登录。

## Host 服务接口

Host 暴露一个 `enterpriseAccount` Remote 服务。认证和资料读取保持为独立的逻辑接口，但共享同一个包、生命周期和 Remote 命名空间。renderer 绝不接收 token 或原始 ID Token、UserInfo 响应。

```ts ignore-check
type EnterpriseUserId = Branded<'EnterpriseUserId'>
type TenantId = Branded<'TenantId'>
type EnterpriseAttemptId = Branded<'EnterpriseAttemptId'>
type PublicAuthErrorCode = 'network' | 'protocol' | 'expired' | 'storage'

interface EnterpriseIdentity {
  readonly issuer: string
  readonly userId: EnterpriseUserId
  readonly tenantId: TenantId
}

interface EnterpriseProfile {
  readonly identity: EnterpriseIdentity
  readonly displayName: string
  readonly username?: string
  readonly email?: string
  readonly avatarUrl?: string
}

interface EnterpriseAttemptView {
  readonly id: EnterpriseAttemptId
  readonly phase:
    | 'initializing'
    | 'waiting-browser'
    | 'exchanging'
    | 'committing'
    | 'succeeded'
    | 'cancelled'
    | 'expired'
    | 'failed'
  readonly authorizeUrl?: string
  readonly expiresAt?: number
  readonly errorCode?: PublicAuthErrorCode
}

type EnterpriseAuthState =
  | { readonly status: 'signed-out'; readonly attempt: EnterpriseAttemptView | null }
  | { readonly status: 'authenticated'; readonly identity: EnterpriseIdentity; readonly expiresAt: number; readonly attempt: null }

type EnterpriseProfileResult =
  | { readonly status: 'ready'; readonly profile: EnterpriseProfile }
  | { readonly status: 'unavailable'; readonly errorCode: PublicAuthErrorCode; readonly cached?: EnterpriseProfile }
  | { readonly status: 'signed-out' }

interface EnterpriseAccountRemote {
  getState(): Promise<EnterpriseAuthState>
  startSignIn(): Promise<EnterpriseAuthState>
  cancelSignIn(id: EnterpriseAttemptId): Promise<EnterpriseAuthState>
  signOut(): Promise<EnterpriseAuthState>
  watchState(signal: AbortSignal): AsyncIterable<EnterpriseAuthState>
  getProfile(): Promise<EnterpriseProfileResult>
  refreshProfile(): Promise<EnterpriseProfileResult>
}
```

`getState()` 读取持久会话是否存在。`startSignIn()` 创建一个尝试，并在授权 URL 可用后返回。桌面外壳在系统浏览器中打开该 URL。`watchState()` 发布尝试进度和凭据变化。`getProfile()` 读取当前缓存资料；`refreshProfile()` 调用 UserInfo，并在 access token 被拒绝后处理一次刷新。

## 强制应用准入

桌面只在 `getState()` 返回 `authenticated` 时进入工作区。启动检查、工作区切换、自定义协议深链接、窗口重建、退出登录、会话过期和 renderer 恢复都应用同一准入规则。

API Key 是否存在绝不授权进入工作区。企业欢迎流程删除用于应用准入的 API Key 和稍后配置路径。模型凭据配置只在企业认证成功后可用。

## 租户与本地数据隔离

业务 API 从已验证 access token 派生用户与租户权限。桌面使用 `issuer + sub` 作为稳定账户范围，并核验该账户保存的 `tenant_id`。

Session、Workspace、设置、文件缓存和其他本地账户数据必须存放在该账户范围内。登录另一个账户时不得暴露前一个账户的本地数据。实现必须在启动打开工作区数据的 Host 前确定账户范围。

## 失败处理

公共账号状态使用四种安全失败类别：`network`、`protocol`、`expired` 和 `storage`。取消是终止性的尝试结果，而不是错误。内部诊断可以标识失败的 OIDC 阶段，但不得包含授权码、PKCE verifier、token、Cookie、原始 claims 或响应体。

无效的 `state` 或 `nonce`、issuer、audience、签名、subject 或 tenant 属于协议失败，不能产生认证。本地凭据写入失败后，会话保持已退出。非明确失败的刷新失败只保留尚未过期的 access token。

## 接受标准

- 真实 Desktop Host 完成带 PKCE 的回环 Authorization Code 流程，并在不向 renderer 暴露 token 的情况下保存已验证会话。
- 无效 state、nonce、issuer、audience、签名、subject 或 tenant 会明确失败，不兑换也不接受凭据。
- refresh 保持 `issuer`、`sub` 和 `tenant_id` 不变；并发调用共享一次刷新，refresh-token 轮换是原子的。
- 本地退出会尽力撤销捕获的 refresh token，即使撤销失败也返回企业登录。
- 企业认证强制启用时，任何 API Key 或稍后配置路径都不能进入工作区。
- 账户 A 退出并登录账户 B 后，无法访问账户 A 的本地工作区数据。
- 企业 access token 不出现在任何模型请求或模型凭据查找中。

## 考虑过的替代方案

- **在网关后保留 DeepSeek 兼容账号协议。** 这会复用现有 UI 和服务代码，但统一认证服务会继承与企业管理登录无关的 DeepSeek 专用端点、余额、通知和账号模型语义。
- **新增通用多 Provider 框架。** 这会支持多个 IdP 或协议，但所有客户使用同一 issuer，产品没有 Provider 选择或租户选择要求。
- **使用 tenant ID 作为用户身份。** 一个租户包含多个账户，因此租户身份不能区分用户，也不能授权账户级数据。
- **保留 API Key 或稍后配置作为应用准入回退。** 任一方式都会绕过强制企业登录。
- **把企业 access token 用于模型请求。** 这会把应用认证耦合到模型凭据，而部署要求模型网关独立。
- **允许应用内账号切换。** 产品要求退出后重新登录；维护多个活跃账户 home 和会话会在没有所需用户流程时增加生命周期与本地数据隔离复杂度。

## 风险

IdP 的浏览器会话可能在本地退出后自动选择前一个账户。必需的 `prompt=select_account` 流程和账户选择页面会缓解该失败；后台资格验证必须证明可以选择另一个账户。

本地删除后的 refresh-token 撤销是尽力而为，因此不可用的撤销端点可能让 refresh token 在远端保持有效，直到其自身过期或被管理撤销。

账户级本地数据要求 Desktop 启动生命周期在打开工作区存储之前已知账户。复用同一个本地数据根会暴露前一账户的 Session 和工作区文件。

强制登录是 Desktop 的产品准入控制。它本身不授权每个本地 Host API 调用；把本地进程视为不可信的部署必须另行增加 Host 准入要求。
