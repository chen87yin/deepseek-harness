---
description: "Packaged platform-login skill for opening and authenticating Chrome data backends."
kind: "package-reference"
---

# @deepseek-ai/dsh-platform-login

English | [中文](README.zh.md)

## Summary

This package registers the bundled `platform-login` skill. The skill opens Google Chrome when needed, ensures one tab for each required platform data backend, and signs in with the selected shop's account from multi-shop settings. It keeps credentials out of model-visible output, pauses on manual verification, and alerts through already-connected messaging connectors when one is configured. Authenticated tabs remain open for the separate `dsh-chrome` platform tools. A packaged Windows Desktop application that includes the Chrome Platform install kit also exposes the bundled `dsh-chrome-platform-install` skill from that kit.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

The shipped `@deepseek-ai/dsh-shop-management-bundle` mounts this provider as the default `platform-login` skill. A custom profile can install and insert the plugin directly:

```yaml
- insert:
    - id: platform-login
      name: '@deepseek-ai/dsh-platform-login'
```

The skill applies after a platform data tool reports `BROWSER_TARGET_REQUIRED` or `LOGIN_REQUIRED`, or when the user explicitly requests platform backend login. It reads the selected shop from the multi-shop SQLite store, detects Google Chrome, and runs the packaged Windows login runner. The runner reuses the foreground Chrome window when one exists, ensures one tab per requested Taobao/Tmall backend, and signs in only when a login form is present. Login input follows human-like interaction: short curved pointer paths, real button presses, account and password typed one character at a time with 20-50 ms delays, and Escape after the account to dismiss Chrome's saved-account popup. On visible CAPTCHA, slider, SMS-code, or device-confirmation UI, it stops immediately without trying another backend or bypassing the check. The skill then sends one credential-free alert through each already-connected messaging connector, such as DingTalk, Feishu, or WeCom, when one is available. A connector failure does not delay the pause or hide the verification requirement.

Before opening Chrome, the skill reads the non-secret shop catalog. When a requested platform has multiple configured shops, it asks the user which shop to use unless that user explicitly selected one for the current task. The runner repeats this check and returns `shop-selection-required` without opening Chrome when the caller omits the confirmation switch. A single configured shop on the requested platform needs no selection prompt.

The provider has no user configuration. Packaged Windows Desktop builds set `DSH_CHROME_PLATFORM_SKILL_ROOT` to the validated install-kit skills directory; direct custom profiles can set the same absolute directory when they package the kit. Configure shops and passwords through **Settings → 多店配置**. Keep the `dsh-chrome` extension installed in the same Chrome profile so the authenticated tabs are available to platform query tools.

## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The plugin contributes one immutable bundled-rank skill candidate and exposes the packaged skill directory as its resource base. When `DSH_CHROME_PLATFORM_SKILL_ROOT` names an absolute skills directory, it registers a second bundled provider that reads `dsh-chrome-platform-install/SKILL.md` and exposes that directory as its resource base. The platform login skill body names the shop-selection rule, runner interface, backend mapping, connector alert, and error handling. `scripts/shop-store.mjs` reads the `shop_management` SQLite record directly; its `list` command omits login accounts and passwords, while `resolve` is reserved for the runner and includes the non-secret same-platform shop count. `scripts/platform-login.ps1` rejects an unconfirmed multi-shop selection before opening Chrome, enumerates actual Chrome browser windows, reuses matching backend tabs or opens missing tabs in the foreground window, uses Windows UI Automation to locate the Taobao login fields and visible verification kind, and invokes `PlatformLoginNative.cs` for foreground focus, curved pointer movement, real clicks, and per-character Unicode input.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Cordis plugin and immutable bundled skill provider |
| [`assets/platform-login/SKILL.md`](assets/platform-login/SKILL.md) | Model-loaded trigger, workflow, credential rules, and result handling |
| [`assets/platform-login/scripts/platform-login.ps1`](assets/platform-login/scripts/platform-login.ps1) | Windows Chrome tab and login runner |
| [`assets/platform-login/scripts/shop-store.mjs`](assets/platform-login/scripts/shop-store.mjs) | Read-only multi-shop SQLite access |
| [`assets/platform-login/scripts/PlatformLoginNative.cs`](assets/platform-login/scripts/PlatformLoginNative.cs) | Window focus and native text input helper |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Shop management](../shop-management/README.md) owns multi-shop persistence and the Host-side login account lookup.
- [Shop management bundle](../shop-management-bundle/README.md) mounts this provider.
- [Skill subsystem](../../../docs/subsystems/skills.md) describes skill discovery and model rendering.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through `dsh-tool-skill`, the `platform-login` catalog entry and loaded workflow tell the model when to invoke the packaged runner, when to ask the user to choose among same-platform shops, how to pause on manual verification, and when to alert through an already-connected messaging connector. Packaged Windows Desktop builds also contribute the `dsh-chrome-platform-install` entry and its installation workflow.

#### KV Cache effect

Installing the provider adds the `platform-login` catalog entry; packaged Windows Desktop builds also add `dsh-chrome-platform-install`. Loading either skill appends its workflow at that point in the session. The provider has no other model-visible input.

## Known Limitations and Deferred Work

- **Windows Chrome only** — the packaged runner uses Windows UI Automation and native input. Other operating systems can load the skill but receive a clear unsupported-platform result.
- **Taobao/Tmall backend map only** — the current runner maps `taobao-tmall` to 生意参谋, 万相台无界, and 百灵. Shops on other configured platforms need platform-specific backend definitions before login automation is available.
- **One account per platform per Chrome profile** — open tabs share Chrome's cookies. Different shops on the same platform require separate Chrome profiles or a sequential login switch outside this skill.
- **Browser tabs remain open** — the runner reuses the foreground Chrome window when one exists, preserves existing tabs, and does not persist login state or close the backend tabs later.
- **Multi-shop selection requires explicit confirmation** — the runner cannot infer whether a shop was chosen by the user. After an explicit user selection on a platform with multiple configured shops, the caller must pass `-ShopSelectionConfirmed`; otherwise the runner returns `shop-selection-required` before opening Chrome.
- **Connector alerts require an existing connection** — the skill uses only a messaging connector already configured and connected in the profile. It does not authenticate a connector or choose a contact. A failed alert still returns the manual-verification result.
- **Installation skill depends on packaged resources** — `dsh-chrome-platform-install` appears only when the Host receives the validated Desktop install-kit skills directory. A profile without that resource continues to expose only `platform-login`.

### Dev Note

None.
