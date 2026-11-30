# Agent Note: Java 后端企业 OIDC 协议

Status: proposed

[English](2026-11-18-enterprise-oidc-java-backend-protocol.md) | 中文

## 问题

Java 后端团队需要一份独立于 DSH 桌面端实现、用于统一认证服务和 API token 消费方的契约。DSH 桌面端实现还包含本地进程生命周期、renderer 状态和桌面账户存储隔离，这些内容不应进入服务端实现。

## 提案

为所有客户实现一个 OIDC 身份提供方和资源服务器授权契约。服务允许多个租户的用户登录，签发 access token 和 refresh token，提供 UserInfo，撤销 refresh token，并向业务 API 提供按租户隔离的授权数据。它不签发或验证模型网关凭据。

OIDC `sub` claim 是全局唯一且永不复用的业务用户 ID。`tenant_id` claim 是独立的必填值。一个租户可以包含多个账户，一个账户只属于一个租户。

## 服务职责

| 组件 | 职责 |
|---|---|
| OIDC 发现 | 发布 issuer、端点、能力和签名元数据 |
| 授权服务 | 认证用户、支持账户选择、验证 PKCE 并签发一次性授权码 |
| Token 服务 | 兑换授权码、轮换 refresh token 并签发 access token 和 ID Token |
| UserInfo 服务 | 为有效 access token 返回当前安全账户资料 |
| 撤销服务 | 撤销 refresh-token 会话及其轮换 token family |
| 业务 API 安全 | 验证 access token 并派生已授权的租户和用户 |

## 客户端注册

| 设置 | 值 |
|---|---|
| Client ID | `dsh-desktop` |
| Client 类型 | 公共原生客户端 |
| Client secret | 无 |
| 允许的回调 host | 严格为 `127.0.0.1` |
| 允许的回调路径 | 严格为 `/oauth/callback` |
| 允许的回调端口 | 任意动态端口 |
| 授权类型 | `authorization_code` |
| 刷新类型 | `refresh_token` |
| PKCE | 必需，仅允许 `S256` |
| Scopes | `openid`、`profile`、`email`、`offline_access` |
| 账户选择 | `prompt=select_account` |
| ID Token 签名 | `RS256` |
| Access Token 签名 | `RS256` |

授权服务器必须拒绝使用其他 scheme、host、path、query 或 fragment 的回调 URI。只有 `127.0.0.1` 上的动态端口有效。

## 发现元数据

Issuer 必须在 `/.well-known/openid-configuration` 发布 HTTPS 发现元数据。

```json
{
  "issuer": "https://auth.example.com",
  "authorization_endpoint": "https://auth.example.com/oauth/authorize",
  "token_endpoint": "https://auth.example.com/oauth/token",
  "userinfo_endpoint": "https://auth.example.com/oauth/userinfo",
  "jwks_uri": "https://auth.example.com/oauth/jwks",
  "revocation_endpoint": "https://auth.example.com/oauth/revoke",
  "response_types_supported": ["code"],
  "grant_types_supported": ["authorization_code", "refresh_token"],
  "code_challenge_methods_supported": ["S256"],
  "token_endpoint_auth_methods_supported": ["none"],
  "scopes_supported": ["openid", "profile", "email", "offline_access"],
  "id_token_signing_alg_values_supported": ["RS256"]
}
```

发现文档和 JWKS 可以缓存。签名密钥轮换会发布新的 `kid`，同时保留旧公钥，直到由旧密钥签发的所有 token 都已过期。

## 授权端点

授权端点要求 `response_type=code`、已注册的 `client_id`、严格允许的回调 URI、已注册 scope 范围内的请求 scope、`S256` PKCE、`state` 和 `nonce`。

```text
GET /oauth/authorize
  ?response_type=code
  &client_id=dsh-desktop
  &redirect_uri=http://127.0.0.1:43121/oauth/callback
  &scope=openid%20profile%20email%20offline_access
  &state=client-state
  &nonce=client-nonce
  &code_challenge=client-challenge
  &code_challenge_method=S256
  &prompt=select_account
```

服务认证租户账户，并允许用户选择要使用的账户。它签发一个绑定 client、账户、租户、redirect URI、PKCE challenge 和 nonce 的授权码。授权码只能使用一次，并在 60 秒后过期。

重定向返回原始 `state` 和授权码。服务不得重定向到验证失败的回调 URI。

## Token 端点

Token 端点接受公共客户端发送的 `application/x-www-form-urlencoded` 请求，不要求 client secret。verifier、redirect URI、client、授权码状态、账户状态或租户状态无效时，它拒绝授权码兑换。

```text
POST /oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code
code=authorization-code
redirect_uri=http://127.0.0.1:43121/oauth/callback
client_id=dsh-desktop
code_verifier=pkce-verifier
```

成功响应具有以下格式。

```json
{
  "access_token": "signed-access-token",
  "token_type": "Bearer",
  "expires_in": 900,
  "refresh_token": "opaque-refresh-token",
  "id_token": "signed-id-token",
  "scope": "openid profile email offline_access"
}
```

Token 响应使用 `Cache-Control: no-store` 和 `Pragma: no-cache`。授权码只能消费一次，即使后续 refresh-token 持久化等步骤失败也是如此。

## Token claims

Access token 是面向业务 API 的签名 JWT。它包含 `iss`、`sub`、`tenant_id`、`aud`、`iat` 和 `exp`。`aud` 值是配置的业务 API audience，不是桌面客户端 ID。

ID Token 是面向 `dsh-desktop` 的签名 JWT。它包含 `iss`、`sub`、`tenant_id`、`aud`、`iat`、`exp` 和 `nonce`。`aud` 值必须准确包含 `dsh-desktop`。

`sub` 是规范业务用户 ID。服务不得复用已删除的 `sub`，也不得签发一个独立且具有权威性的 `user_id` claim。账户保持启用时，服务在登录和 refresh 过程中保持相同 `sub` 和 `tenant_id`。

Access token 默认 15 分钟后过期。Refresh token 是不透明值，至少包含 256 位熵，并且只保存哈希。ID Token 和 access token 使用 `RS256` 并包含可解析的 `kid`。

## UserInfo

UserInfo 要求 `Authorization: Bearer <access-token>`，并返回当前账户资料。

```json
{
  "sub": "user-10001",
  "tenant_id": "tenant-a",
  "name": "Alice",
  "preferred_username": "alice",
  "email": "alice@tenant-a.example",
  "email_verified": true,
  "picture": "https://auth.example.com/avatars/user-10001"
}
```

`sub` 和 `tenant_id` 为必填项。可选显示字段不可用时省略。无效 token、禁用账户、禁用租户或已删除账户返回 HTTP 401 和 `WWW-Authenticate: Bearer`。

## 刷新

刷新使用同一个 Token 端点。

```text
POST /oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=refresh_token
refresh_token=opaque-refresh-token
client_id=dsh-desktop
```

每次成功刷新都会消费提交的 refresh token，并在同一 token family 中返回新的不透明 refresh token。复用已消费的 refresh token 会撤销完整 token family，并返回 `invalid_grant`。

刷新响应包含新的 access token 和 refresh token。响应可以省略 `id_token`；客户端保留已保存的公共身份。`id_token` 存在时，它与登录响应包含相同的 `sub`、`tenant_id`、issuer 和 client audience。

refresh token 过期、被撤销、未知或已消费，账户停用或租户停用时，刷新返回 `invalid_grant`。除部署配置更短生命周期外，refresh token 在 30 天后过期。

## 撤销

撤销端点接受不带 secret 的公共客户端请求。

```text
POST /oauth/revoke
Content-Type: application/x-www-form-urlencoded

token=opaque-refresh-token
token_type_hint=refresh_token
client_id=dsh-desktop
```

有效撤销请求会撤销完整 refresh-token family，并返回 HTTP 200。未知或已撤销 token 也返回 HTTP 200，这是 token 撤销的协议要求。撤销不会使已签发的 access token 失效；access-token 生命周期限制残余访问时间。

## 业务 API 授权

每个第一方业务 API 验证 access token 的签名、`iss`、`aud`、`exp`、`sub` 和 `tenant_id`。后端从这些 claims 派生已授权用户和租户。

API 不得信任查询参数、请求头或请求体提供的 `user_id`、`account_id` 或 `tenant_id`。路由包含租户标识时，服务必须要求它与已验证的 `tenant_id` claim 一致。

需要立即停用时，API 检查租户和账户当前状态。停用前签发的 token 在 `exp` 前仍然结构有效，因此敏感端点还必须查询当前账户和租户状态，或依赖配置的最大 access-token 生命周期。

## 持久化约束

| 实体 | 必需约束 |
|---|---|
| 租户 | 稳定 ID 和状态 |
| 账户 | 全局唯一且永不复用的 `sub`、一个 `tenant_id`、状态和凭据 |
| 授权码 | 唯一哈希、一次性状态、过期时间、client、redirect URI、PKCE challenge、nonce、账户和租户 |
| Refresh token | 唯一哈希、token-family ID、账户、租户、client、过期时间、消费状态和撤销状态 |
| 签名密钥 | `kid`、算法、私钥引用、激活状态和退役状态 |

授权码和 refresh token 是高熵随机值。保存密码学哈希，不保存原始值。PKCE verifier 永不持久化；只保存 challenge。Refresh token 轮换必须在同一事务内记录前一个 token 的消费和替换。

## 错误响应

OAuth 端点返回包含 `error` 和可选非敏感 `error_description` 的 JSON 错误。

```json
{
  "error": "invalid_grant",
  "error_description": "The authorization grant is invalid."
}
```

格式错误输入使用 `invalid_request`，认证失败使用 `invalid_client`，无效授权码或 refresh token 使用 `invalid_grant`，不支持的授权类型使用 `unsupported_grant_type`，无效 scope 使用 `invalid_scope`。

错误绝不包含授权码、PKCE verifier、access token、refresh token、密码、原始 claims、签名密钥或堆栈。日志标识操作和失败类别，但不记录这些值。

## 接受标准

- 发现端点返回配置的 issuer，以及全部必需端点、授权类型、scope、PKCE 和签名能力。
- 授权端点只接受 `127.0.0.1` 上路径为 `/oauth/callback` 的动态回环端口，并拒绝其他所有回调。
- 授权码只能使用一次，在 60 秒后过期，并绑定 client、redirect、PKCE challenge、nonce、账户和租户。
- Access Token 和 ID Token 携带正确的 issuer、audience、`sub`、`tenant_id`、`iat`、`exp` 和 `kid` 值。
- Access token 过期、账户停用或租户停用后，UserInfo 返回 HTTP 401。
- Refresh 轮换 token，保持身份和租户不变，并在已消费 token 被复用时撤销完整 family。
- 对有效、未知和已撤销 refresh token，撤销端点都返回 HTTP 200，同时撤销现存 family。
- 客户端提供的租户与 access-token claim 不一致时，业务 API 拒绝请求。
- 测试证明日志和错误响应不包含凭据或原始 token 内容。

## 考虑过的替代方案

- **为每次 API 请求使用不透明 access token 和 introspection。** 这会集中验证有效性，但每次业务请求都增加一次认证服务往返。签名短时 JWT access token 让租户授权可在本地完成。
- **让登录和模型访问使用同一个 token。** 部署要求模型网关独立，因此模型凭据不属于企业身份服务。
- **使用 tenant ID 作为用户 ID。** 一个租户有多个账户，因此租户身份不能区分用户。
- **第一版支持多个 IdP。** 所有客户使用同一 issuer；多 IdP 注册表在没有当前产品要求时增加配置和选择行为。
- **Refresh token 在过期前重复使用。** 不轮换的复用无法检测被复制的 refresh token，并扩大泄漏影响。

## 风险

桌面用户退出后，IdP 浏览器会话可能仍选择前一个账户。授权服务必须遵守 `prompt=select_account`，并证明可以选择另一个账户。

短 access-token 生命周期限制账户或租户停用后的延迟。需要立即撤销的业务 API 必须检查当前账户状态或使用服务端撤销机制。

签名密钥退役不得早于该密钥签发的所有 access token 和 ID Token 过期。错误的密钥退役会破坏仍缓存 token 的所有消费方。

`tenant_id` 缺失、格式错误、未知、未激活或与账户不一致时，租户授权明确失败。把缺失租户视为默认租户会跨越必需的数据边界。
