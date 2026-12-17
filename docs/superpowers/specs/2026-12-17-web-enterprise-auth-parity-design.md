# DSH Web 与桌面端企业认证一致性设计

## 1. 目标

DSH Web 与桌面客户端使用同一套企业 OIDC 账号、模型网关和企业账号级 Session/storage 数据。

桌面客户端已经登录时，Web 启动后直接复用 Windows Credential Manager 中的企业会话和账号 scope，不重复执行 OIDC 登录。

## 2. 非目标

- 不增加 Web 首次登录界面；没有已保存企业会话时，Web 保持未登录状态。
- 不监听其他进程的登录变化；Web 运行期间账号切换后，需要重启 Web 才会绑定新的账号 scope。
- 不改变桌面客户端的准入界面和打包内置 issuer 方式。
- 不改变普通自定义 profile 的 bundle 选择；只有选中企业认证 bundle 的 profile 才解析企业账号 scope。

## 3. 组合

`web` 默认 profile 与 `desktop` 一样加载 `@deepseek-ai/dsh-enterprise-auth-bundle`。该 bundle 禁用内置 DeepSeek 账号、账号通知和账号模型路由，挂载企业账号、企业账号 UI、企业模型网关和账号级存储。

只替换完全匹配旧默认 Web bundle 列表的已有 profile。包含额外 bundle 的自定义 Web profile 保持原列表，必须显式添加企业认证 bundle。

## 4. 认证数据

企业登录记录保存在 Windows Credential Manager 的 `record:enterprise-account/session`，由 Desktop 与 Web 共用。记录中的 `issuer` 和 `userId` 通过现有规则计算账号 scope：`SHA-256(issuer + NUL + userId)`。

只有记录中的 `issuer` 与当前配置的 `DSH_ENTERPRISE_ISSUER` 相同、`clientId` 与当前企业账号客户端一致时，记录才可复用。不匹配的记录视为未登录，不用于账号 scope、模型访问或令牌刷新。

Web 与 Desktop 默认使用同一个 `DSH_HOME`，因此使用相同 scope 时会访问同一个 `accounts/<scope>/sessions` 和 `accounts/<scope>/storages`。

## 5. 启动顺序

账号 scope 必须在 Session/storage 插件读取配置前确定。

profile 启动器在组合 profile 后检查：

1. 用户没有显式设置 `DSH_ACCOUNT_SCOPE`。
2. 当前 profile 实际加载了企业认证 bundle。

两个条件都满足时，启动器同步读取企业账号 Keyring 记录，验证记录的 issuer 和 client ID 与当前配置一致，再计算 scope 并写入 `DSH_ACCOUNT_SCOPE`，然后才加载 profile 配置。

没有记录时不写 scope，Web 使用未登录的 `unscoped` 路径。记录损坏或 Keyring 读取失败时停止启动，不退回到另一个账号目录。

显式 `DSH_ACCOUNT_SCOPE` 始终优先，供桌面客户端及其测试控制重启行为。

## 6. 下游隔离

- 企业账号 scope 解析和企业认证组合放在 `packages/downstream`。
- `packages/util/official-bundles` 的 Web 默认组合与旧 profile 迁移扩展现有 `10-profile-integration` patch。
- profile 启动前注入 scope 无法由下游插件完成，因为 Session/storage 配置在插件激活前求值；新增一个 manifest-owned patch 只修改 CLI 的 profile 启动点和对应测试。
- 所有 upstream patch 都由生成器重建，不手工编辑。

## 7. 验收标准

- 新建 Web profile 同时包含 `dsh-web-app` 和 `dsh-enterprise-auth-bundle`。
- 只包含旧默认 Web bundle 的 profile 升级到新默认组合；自定义 Web profile 不被重写。
- Web 与 Desktop 从同一 Keyring 记录得到相同账号 scope。
- 未显式设置 scope、加载企业 bundle 且存在已登录记录时，Web 在加载 Session/storage 配置前得到该 scope。
- 没有记录、未加载企业 bundle或显式设置 scope 时不覆盖环境。
- 损坏记录和 Keyring 读取失败阻止启动，不静默使用其他目录。
- 英文与中文文档说明 Web 复用已登录企业会话以及运行中切换账号需要重启的边界。
