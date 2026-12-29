---
name: platform-login
description: Use when a platform data tool reports BROWSER_TARGET_REQUIRED or LOGIN_REQUIRED, or when the user explicitly asks to open or sign in to a platform data backend.
---

# Platform data backend login

Use this skill only after a platform data tool reports `BROWSER_TARGET_REQUIRED` or `LOGIN_REQUIRED`, or when the user explicitly asks to sign in to a platform data backend. Do not open a browser or run this workflow merely because a platform data query may happen later.

This workflow first checks the login configuration stored by the multi-shop Settings page. When the target platform has one configured shop, the runner uses that shop's saved account and password. When it has none, the runner still opens the required backend tabs and pauses for manual login. When it has several, the user must select the shop for this login. The workflow opens Chrome when needed, ensures one tab per required backend, reuses a matching open tab, and leaves the tabs open for the separate `dsh-chrome` platform tools. It does not query platform data, save login state, close the user's existing tabs, or create a new shop.

## Credential boundary

The login runner is the only supported credential reader. It queries the selected platform in the multi-shop SQLite store and keeps any saved account and password inside the runner process. A missing shop configuration is a valid manual-login path, not a reason to stop before opening Chrome.

- Never run `shop-store.mjs resolve` directly.
- Never read the SQLite file, print a password, print the full credential JSON, or copy credentials into commands, files, replies, or test fixtures.
- Pass only a stable shop ID and backend names to the runner.
- Use the runner's non-secret JSON result to decide what to tell the user.

## Select the shop and backends

1. Always run the non-secret catalog command with the `pwsh` tool before selecting a shop or deciding to enter manual login:

   ```powershell
   node '<platform-login skill directory>/scripts/shop-store.mjs' list
   ```

2. Group the configured shops by `platformId`, and inspect only `taobao-tmall` shops for the current supported backends. A shop explicitly selected by the user for the current task counts as confirmation, including an answer to the shop-selection question. A shop ID that appears only in older conversation history, task metadata, or the agent's own inference does not.
3. When `taobao-tmall` has no configured shop, do not ask the user to configure Settings first, do not ask for credentials in chat, and do not pass `-ShopId`. Run the login workflow without a shop ID so the runner opens the backend tabs and enters manual login when a login form is visible.
4. When `taobao-tmall` has exactly one configured shop, do not ask a selection question and do not pass `-ShopId`. The runner selects that shop's saved account and password automatically.
5. When `taobao-tmall` has more than one configured shop and the user has not explicitly selected one, ask with `ask_user_question` before opening Chrome or running the login runner. Offer every configured shop for that platform as a single-select choice and include the stable shop ID when names are equal. Do not choose the first, newest, scheduled, or otherwise most likely shop, and do not mark one as recommended. If the user skips or cancels the question, stop without opening Chrome. When several required platforms have multiple shops, collect the choices in the same user interaction when the available question tool supports it.
6. Map the failed or requested platform tools to backends:

   | Platform tools | Backend name | Chrome tab |
   | --- | --- | --- |
   | `sycm_*` | `sycm` | 生意参谋 `https://sycm.taobao.com/` |
   | `wxt_*` | `wxt` | 万相台无界 `https://one.alimama.com/` |
   | `bailing_*` | `bailing` | 百灵 `https://branding.alimama.com/` |

   If one request needs several backends, or a collection prompt invokes this skill before selecting individual query tools, pass all supported backends together as `sycm,wxt,bailing` so the runner ensures one tab for each backend. The current backend definitions apply to the `taobao-tmall` platform. If `shop-store.mjs list` reports another platform, explain that the installed `dsh-chrome` platform adapters do not yet support its data backends.

## Run the login workflow

Run the packaged runner once with comma-separated backends. Use this command when the platform has no configured shop or exactly one configured shop:

```powershell
& '<platform-login skill directory>/scripts/platform-login.ps1' -Backends 'sycm,wxt'
```

The runner queries the local multi-shop configuration itself. With one shop it uses the saved credentials; with none it continues in manual-login mode.

When `taobao-tmall` has multiple configured shops, use only the shop explicitly selected by the user and add `-ShopSelectionConfirmed`:

```powershell
& '<platform-login skill directory>/scripts/platform-login.ps1' -ShopId '<confirmed shop id>' -Backends 'sycm,wxt' -ShopSelectionConfirmed
```

The switch means the selected shop came from an explicit user selection for the current task or the user's answer to the shop-selection question. Never use it to bypass a missing or ambiguous user selection.

Set the command timeout to at least 180 seconds. The runner:

- verifies Google Chrome is installed and fails clearly when it is not;
- queries local multi-shop configuration for `taobao-tmall` before opening Chrome;
- automatically uses the saved account and password when exactly one shop is configured;
- rejects a missing shop ID when multiple shops are configured and returns `shop-selection-required` without opening Chrome unless `-ShopSelectionConfirmed` accompanies the explicitly selected shop;
- continues without credentials when no shop is configured and opens the requested backend tabs for manual login;
- reuses the foreground Chrome window and the user's normal Chrome profile, so the existing `dsh-chrome` extension and session cookies remain available, and starts Chrome when no browser window is open;
- reuses a matching tab or opens one tab for every requested backend;
- reuses an already authenticated tab without entering credentials;
- enters credentials only when a platform login form is present: moves the pointer along short curved paths, clicks with a realistic press duration, types the account and password one character at a time with 20-50 ms delays, and presses Escape after the account to dismiss Chrome's saved-account popup;
- never fills the account or password with UI Automation value assignment and never invokes the login button through UI Automation;
- verifies the expected platform origin after submission;
- detects visible CAPTCHA, slider, SMS-code, device-confirmation, or other human-verification UI;
- stops immediately, keeps the affected backend tab selected, and returns `human-verification-required` without trying another backend or bypassing the check;
- does not enter or submit credentials in manual-login mode; when a login form remains visible, it keeps that backend tab selected and returns `manual-login-required`.

Do not run the login runner through `cua_run_code`, and do not operate the browser concurrently with it.

## Handle the result

The runner prints one JSON object and exits with a stable code.

- `status: "shop-selection-required"` (exit 4): no browser was opened. Run the non-secret catalog command, ask which shop of the target platform to use, and rerun with that selected shop ID and `-ShopSelectionConfirmed`.
- `status: "manual-login-required"` (exit 5): no configured shop was available, the requested backend tabs remain open, and at least one tab shows a login form. Tell the user to complete the login manually in the open Chrome tabs without asking for the credentials or password in chat. Do not write a shop configuration on the user's behalf and do not query platform data yet. After the user confirms login, resume the original query; if a platform tool still reports `LOGIN_REQUIRED`, run this skill again.
- `status: "logged-in"` (exit 0): all requested backend tabs are ready and remain open. Continue the original platform query with the `dsh-chrome` tools. Do not close the tabs.
- `status: "human-verification-required"` (exit 3): this is a terminal result for the current login invocation. Stop all platform automation immediately. Do not try the remaining backends, resubmit the login form, bypass the check, or query platform data.

  Before returning the task to the user, notify through connectors already configured and connected in this profile:

  1. Use the normal messaging workflow of each available connector skill that is already connected, such as `dingtalk`, `feishu`, or `wecom`. Do not start connector sign-in, ask for authorization, or search the contact directory for this alert.
  2. Prefer the signed-in user's own direct chat or bot conversation as the destination. Send one concise message through each such configured connector. This alert is authorized by the login workflow; do not ask for a second confirmation solely to send it.
  3. Include the shop name, the named backend from the runner result, the detected verification kind when present, and the instruction to complete verification in the already-open Chrome tab. Never include the account, password, cookies, tokens, or other credentials.
  4. A connector failure must not delay the pause, change the runner status, trigger retries, or trigger a connector login flow. Report a failed notification briefly in the final response and still return the original verification requirement.
  5. If no messaging connector is configured and connected, skip notification and report the verification directly in the response.

  Tell the user which named backend tab needs attention and ask them to complete the verification in the open Chrome tab. Do not ask for the code or password, do not bypass the check, and do not continue other automation while waiting. After the user confirms completion, resume the original query; if a platform tool still reports `LOGIN_REQUIRED`, run this skill again.
- `status: "failed"` (exit 1): report the runner's safe message. If it says the saved credentials were rejected, tell the user to correct the account or password in Settings → 多店配置. Never print the configured account or password in the reply.

The result's `tabs` array contains only backend names, tab positions, non-secret statuses, and the detected verification kind when present. Never expand or inspect the runner's internal credential objects after it exits.
