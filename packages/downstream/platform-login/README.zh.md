---
description: "用于打开并登录 Chrome 数据后台的打包 platform-login Skill。"
kind: "package-reference"
---

# @deepseek-ai/dsh-platform-login

[English](README.md) | 中文

## 概述

本包注册随包提供的 `platform-login` Skill。该 Skill 先查询本机多店配置：只配置一家店铺时使用保存的账号和密码；没有配置店铺时打开后台标签页等待人工登录；配置多家店铺时要求明确选择。它按需打开 Google Chrome，为每个需要的平台数据后台确保存在一个标签页。它不把凭据放入模型可见输出，在遇到人工验证时暂停；如果已配置消息连接器，还会通过已连接的连接器发送提醒。打开的标签页会保留给独立 `dsh-chrome` 平台工具继续查询。包含 Chrome Platform 安装套件的 Windows Desktop 安装包还会提供随包 `dsh-chrome-platform-install` Skill。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用本包

随包提供的 `@deepseek-ai/dsh-shop-management-bundle` 已把本提供方作为默认 `platform-login` Skill 挂载。自定义 profile 也可以直接安装并插入插件：

```yaml
- insert:
    - id: platform-login
      name: '@deepseek-ai/dsh-platform-login'
```

平台数据工具返回 `BROWSER_TARGET_REQUIRED` 或 `LOGIN_REQUIRED` 后，或用户明确要求登录平台后台时，该 Skill 才适用。它检测 Google Chrome，并运行打包的 Windows 登录脚本。脚本在已有 Chrome 窗口时复用它，为每个请求的淘宝/天猫后台确保存在一个标签页。`taobao-tmall` 只配置一家店铺时，脚本使用保存的账号和密码登录；没有配置店铺时，脚本保留已打开的标签页，并在页面出现登录表单时返回 `manual-login-required`，由用户人工登录。使用配置登录时，输入模仿人工交互：鼠标沿短弧线移动、真实按下按钮、账号和密码按 20–50ms 间隔逐字输入，并在账号后按 Esc 关闭 Chrome 的已保存账号浮层。遇到可见的验证码、滑块、短信或设备确认界面时，脚本立即停止，不再尝试其他后台，也不绕过验证。随后，Skill 会通过每个已经连接且可用的消息连接器发送一条不含凭据的提醒，例如钉钉、飞书或企业微信。连接器发送失败不会延迟暂停，也不会掩盖人工验证要求。

打开 Chrome 前，Skill 会读取不含凭据的店铺目录。`taobao-tmall` 没有配置店铺时，调用登录脚本但不传 `-ShopId`，进入人工登录流程。只配置一个店铺时也不传 `-ShopId`，脚本自动选择保存的账号和密码。配置多个店铺时，只要用户没有为当前任务明确选择其中一个，Skill 就会先询问使用哪个店铺，再把该 ID 与 `-ShopSelectionConfirmed` 一起传入。脚本会再次执行这些检查；存在多个店铺但没有确认选择时，会在打开 Chrome 前返回 `shop-selection-required`。

本提供方没有用户配置项。打包后的 Windows Desktop 会把 `DSH_CHROME_PLATFORM_SKILL_ROOT` 设为已验证安装套件的 skills 目录；直接使用自定义 profile 时，也可以在随包提供该套件时设置同一个绝对目录。请通过 **设置 → 多店配置** 配置店铺和密码。`dsh-chrome` 扩展必须安装在同一个 Chrome 配置文件中，平台查询工具才能使用已登录的标签页。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

插件贡献一个不可变的 bundled 级别 Skill 候选，并把打包的 Skill 目录暴露为资源根目录。当 `DSH_CHROME_PLATFORM_SKILL_ROOT` 指向绝对 skills 目录时，插件还会注册第二个 bundled 提供方，读取 `dsh-chrome-platform-install/SKILL.md` 并把该目录暴露为资源根目录。平台登录 Skill 正文声明配置查询、人工登录回退、店铺选择规则、脚本入口、后台映射、连接器提醒和结果处理。`scripts/shop-store.mjs` 直接读取 `shop_management` SQLite 记录；其中 `list` 命令不包含登录账号和密码，`resolve` 仅供登录脚本调用，返回已配置凭据、`manual-login` 或不含凭据的 `selection-required` 结果。`scripts/platform-login.ps1` 会在打开 Chrome 前解析或拒绝店铺配置，枚举实际的 Chrome 浏览器窗口，在前台窗口中复用匹配的后台标签页或打开缺失标签页，使用 Windows UI Automation 定位淘宝登录字段和可见验证类型，并通过 `PlatformLoginNative.cs` 完成窗口聚焦、弧线指针移动、真实点击和逐字 Unicode 输入。

### 源码映射

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | Cordis 插件与不可变的 bundled Skill 提供方 |
| [`assets/platform-login/SKILL.md`](assets/platform-login/SKILL.md) | 模型加载的触发条件、流程、凭据规则和结果处理 |
| [`assets/platform-login/scripts/platform-login.ps1`](assets/platform-login/scripts/platform-login.ps1) | Windows Chrome 标签页和登录脚本 |
| [`assets/platform-login/scripts/shop-store.mjs`](assets/platform-login/scripts/shop-store.mjs) | 只读的多店 SQLite 访问 |
| [`assets/platform-login/scripts/PlatformLoginNative.cs`](assets/platform-login/scripts/PlatformLoginNative.cs) | 窗口聚焦和原生文本输入辅助代码 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [店铺管理](../shop-management/README.zh.md) 负责多店持久化与 Host 侧登录账号读取。
- [店铺管理 Bundle](../shop-management-bundle/README.zh.md) 挂载本提供方。
- [Skill 子系统](../../../docs/subsystems/skills.zh.md) 说明 Skill 发现和模型呈现。

-----

<a id="model-experience"></a>
## 模型体验

通过 `dsh-tool-skill` 间接提供：`platform-login` 目录项和加载后的工作流告诉模型何时调用打包脚本、何时使用唯一配置的店铺、何时让用户选择同平台的店铺、何时继续人工登录、遇到人工验证时如何暂停，以及何时通过已经连接的消息连接器发送提醒。打包后的 Windows Desktop 还会提供 `dsh-chrome-platform-install` 目录项及其安装工作流。

#### KV Cache 影响

安装本提供方会增加 `platform-login` 目录项；打包后的 Windows Desktop 还会增加 `dsh-chrome-platform-install`。加载任一 Skill 时会在该会话位置追加其工作流。本提供方没有其他模型可见输入。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- **仅支持 Windows Chrome** — 打包脚本使用 Windows UI Automation 和原生输入。其他操作系统可以加载本 Skill，但会收到明确的不支持平台结果。
- **当前只映射淘宝/天猫后台** — 当前脚本把 `taobao-tmall` 映射到生意参谋、万相台无界和百灵。其他已配置平台的店铺需要先实现对应后台定义，才能使用登录自动化。
- **同一 Chrome 配置文件下每个平台只有一个账号** — 打开的标签页共享 Chrome Cookie。同平台的不同店铺需要独立 Chrome 配置文件，或在本 Skill 之外按顺序切换账号。
- **浏览器标签页保持打开** — 已有 Chrome 窗口时脚本会复用它并保留已有标签页；脚本不持久化登录状态，也不再关闭这些后台标签页。
- **人工登录不会创建店铺配置** — 没有 `taobao-tmall` 店铺时，脚本会打开后台标签页并返回 `manual-login-required`；它不会保存用户手动输入的凭据，也不会在设置页新增记录。
- **多店选择必须明确确认** — 运行器无法自行判断店铺是否由用户选择。目标平台配置了多个店铺时，调用方必须在用户明确选择后传入 `-ShopSelectionConfirmed`；否则运行器会在打开 Chrome 前返回 `shop-selection-required`。
- **连接器提醒依赖已有连接** — Skill 只使用 profile 中已经配置且连接的消息连接器，不会为提醒去登录连接器或选择联系人。提醒发送失败时仍会返回人工验证结果。
- **安装 Skill 依赖随包资源** — 只有 Host 收到已验证的 Desktop 安装套件 skills 目录时，`dsh-chrome-platform-install` 才会出现。没有该资源的 profile 仍只提供 `platform-login`。

### 开发备注

无。
