---
description: "Run local Chrome login and report-generation work for another same-machine application through an authenticated Windows Named Pipe."
kind: "package-reference"
---

# @deepseek-ai/dsh-ecom-agent-bridge

English | [中文](README.zh.md)

## Summary

Use this package to let a same-machine Windows application request Chrome template validation, platform login, browser lifecycle, session reset, and report generation through an authenticated Named Pipe. The bridge keeps its login Chrome open for the caller to use and runs report generation without a browser. The shipped Web and Desktop profiles enable it on Windows. It is intended for a controlled Windows machine and closes every local Chrome process before each login. It does not initialize templates, connect extensions, access business services, or retain caller business state.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The shipped Web and Desktop profiles include this package on Windows through `@deepseek-ai/dsh-merchant-report-bundle`. Mount it explicitly in other profiles or override its shipped configuration.

### When to choose it

Choose this package when a local Windows caller must hand Chrome login and report generation to DSH while retaining ownership of its jobs, uploads, and business data. It is not a general remote automation service: the caller uses the same-user Named Pipe, prepares Chrome templates, configures the login Skill, and selects a report Skill and shop for each report request.

### Minimal configuration

Direct mounts must supply every field, and path validation occurs before the corresponding operation uses a path.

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

The generated [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-ecom-agent-bridge) is the authority for every accepted field.

The shipped Web and Desktop profiles supply these defaults on Windows: Chrome under `ProgramFiles`, `templateRoot`, `templateMarkerPath`, and `workspaceRoot` under `%LOCALAPPDATA%\ecom-chrom-bridge` (`chrome-template.json` for the marker and `jobs` for workspaces), `profileRoot` under `%LOCALAPPDATA%\DeepSeek Harness\ecom-agent-bridge\tasks`, extension id `dlioojcceacbffnbinpchecondjfkaje`, login skill `platform-login`, and timeouts of 30000 ms and 15000 ms. Override any field with the matching `DSH_ECOM_AGENT_BRIDGE_*` environment variable (`CHROME_EXECUTABLE_PATH`, `CHROME_STARTUP_TIMEOUT_MS`, `CHROME_EXIT_TIMEOUT_MS`, `TEMPLATE_ROOT`, `TEMPLATE_MARKER_PATH`, `PROFILE_ROOT`, `WORKSPACE_ROOT`, `EXTENSION_ID`, `LOGIN_SKILL_NAME`) or with an `ecom-agent-bridge` profile patch. Non-Windows hosts disable the shipped row.

The bridge creates each temporary login or report Agent with the current DSH default model from `agentDefaultModel`. Configure a routable default model before starting the profile.

The active profile must provide CUA and the shell services used by `@deepseek-ai/dsh-tool-pwsh`. The bridge mounts that official tool in the temporary login Agent because the configured login Skill reads the real pointer position before human-like movement. Both login and report Agents retain the profile's CUA tools, switch to the `danger-full-access` permission preset before their first turn, and automatically approve blocking approval questions.

### Bridge methods

- `bridge.syncChromeTemplate` validates a caller-prepared template marker and retains only a matching `ready` template.
- `bridge.loginPlatform` closes every local `chrome.exe`, removes Bridge-owned residual profiles, copies the template, launches one visible Chrome, and runs the configured login Skill in a temporary Agent.
- `bridge.closeBrowser` closes the browser owned by that `bridgeSessionId`, waits for exit, and deletes its copied profile. `completed` retains the id for one report, while `failed` and `cancelled` release it for recovery. A missing browser returns `NO_ACTIVE_BROWSER`; another active interaction or non-concurrent operation returns `BRIDGE_SESSION_BUSY`.
- `bridge.generateReport` runs the requested `skillName` and gives the temporary report Agent the requested `shopName`; it returns metadata for `output/report.html`, `output/data.md`, and `output/data.json`.
- `bridge.cancelOperation` cancels the matching login or report Agent through a separate short connection. It returns `cancelled: true` only for a matching active operation; an already settled or unmatched operation returns `cancelled: false` without changing its result.
- `bridge.resetSession` cancels an active login or report and waits for it to settle, closes the Bridge-owned Chrome, removes its copied profile, and restores idle state. It returns `reset: false` when no Bridge interaction is active. Cleanup failure keeps the session retryable and returns a stable error.

An open browser blocks a second login and report generation with the same `bridgeSessionId`. A report does not require a browser. A successful `completed` close retains the same id for one report; a `failed` or `cancelled` close releases it so recovery can retry login or report generation. The caller must not reuse an id after a normally completed report, and recovery must reset the original interaction before re-entering the workflow.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The bridge owns one active external interaction. The runtime coordinates template state, the Bridge-owned browser, the current temporary Agent, cancellation, and cleanup; the Named Pipe layer only authenticates callers and validates line-delimited requests.

Login and report Agents select separate native tool roots and retain the profile's tools, including CUA. Login Agents mount `pwsh` for pointer lookup and register `bridge_login_result`; the login task requires CUA to select the sole running Chrome returned by `cua.listApps()` and never launch a second instance. Report Agents also register workspace-confined `read`, `write`, and `edit` tools; the report task identifies `parameters.json`, `modules/<id>.json`, and the `{ ok, matched, data }` wrapper, instructs the Agent to skip empty module arrays, and still produces an empty report successfully when every module is empty. It also requires all three artifacts to come from one model before Skill-defined verification, runs only verification commands named by the report Skill, and does not search for or invent a separate verifier. A passing self-check or verification run named by that Skill is the stop condition. Every temporary Agent runs with `danger-full-access` and automatically approves blocking approval questions, including CUA application access and system input. Chrome starts without a remote debugging endpoint and closes through process-tree termination; report artifacts are re-read and hashed by the bridge.

| Source | Responsibility |
|---|---|
| [`src/server.ts`](src/server.ts) | Named Pipe authentication, 1 MiB framing limit, discovery publication, and close cleanup |
| [`src/bridge.ts`](src/bridge.ts) | Six-method state machine, cancellation, session reset, Agent orchestration, and runtime disposal |
| [`src/chrome.ts`](src/chrome.ts) | Process ownership, template copies, visible launch, close, and residual cleanup |
| [`src/login-tools.ts`](src/login-tools.ts) | Login tools, pointer helper, result recording, and cancellation |
| [`src/auto-approval.ts`](src/auto-approval.ts) | Automatic approval answerer for temporary Agents |
| [`src/report-tools.ts`](src/report-tools.ts), [`src/artifacts.ts`](src/artifacts.ts) | Workspace file tools and fixed artifact validation |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Architecture](../../../docs/architecture.md) — Cordis composition and extension points.
- [Core service and Agent registry](../../../docs/subsystems/core.md) — temporary Agent creation, cancellation, and disposal.
- [Skills](../../../docs/subsystems/skills.md) — configured Skill lookup and model-facing rendering.
- [Tools](../../../docs/subsystems/tools.md) — scoped tool roots and execution.

-----

<a id="model-experience"></a>
## Model Experience

### Temporary Agent task

#### What the model sees

The configured login Skill or request-selected report Skill rendered as one `<skill_content>` block, followed by a package-owned task message. The login message lists platform keys, login URLs, accounts, and passwords because the CUA login Skill types them as system input. The report message names the selected shop, `input.json`, `parameters.json`, `modules/<id>.json`, the empty-module behavior, and the three required output files. It requires one-model generation before Skill-defined verification, runs only verification commands named by the report Skill, excludes CUA and manual browser inspection for report verification, and stops after the named self-check or verification run passes.

#### Token effect

Conditional: each bridge operation creates a fresh temporary Agent, so the selected Skill and task message consume input tokens only during that operation. Tool calls and results append to that temporary Session and remain unavailable to callers.

#### KV Cache effect

Independent: each operation starts an empty Session. Changes to the configured Skill, task message, or visible tool schemas can invalidate reuse inside a new operation but do not change a normal user Session.

### Login-only tools

#### What the model sees

The CUA program tool supplied by the enabled profile, `pwsh` for the login Skill's pointer lookup, and `bridge_login_result`. Profile tools are retained; no Playwright MCP or browser debugging endpoint is mounted.

#### Token effect

Conditional: the CUA and `pwsh` tool schemas are visible only in a login Agent. The task message carries the caller-supplied accounts and passwords into that temporary Agent and its Session, while the result call adds one boolean outcome. CUA consent calls can add one temporary approval result without reaching normal user Sessions.

#### KV Cache effect

Append-only after each tool call within the temporary login Agent. Tool registration changes for the next login Agent do not rewrite any normal user Session.

### Report-only tools

#### What the model sees

The package-owned `read`, `write`, and `edit` schemas plus the enabled profile's CUA program tool and other profile tools. Reads through the package-owned `read` tool are limited to the provided workspace, while writes and edits through `write`/`edit` are limited to `output/`. Blocking approvals, including CUA application access and system input, are answered automatically.

#### Token effect

Conditional: schemas are visible only in a report Agent. File contents returned by `read` and tool arguments add to that temporary Session.

#### KV Cache effect

Append-only after each tool call within the temporary report Agent. A new report starts a new Session and does not alter normal user Session prefixes.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Controlled Windows host only** — login requires exclusive control of every local `chrome.exe` process, and the caller connects to a same-user Windows Named Pipe.
- **One bridge-serving host at a time** — the current-user discovery file names one process, so do not run Web and Desktop bridge instances concurrently.
- **One interaction at a time** — the bridge owns at most one active `bridgeSessionId` and one copied-profile Chrome.
- **Templates remain caller-owned** — the bridge validates synchronized template metadata but does not initialize, repair, or modify templates or Chrome extensions.
- **No automatic recovery** — the bridge does not resume login or report work after its process restarts; startup removes Bridge-owned residual processes and profiles.
- **Temporary Agents have full access** — login and report Agents switch to `danger-full-access` before their first turn and automatically approve every blocking approval question. Use this bridge only on a controlled machine.
- **Login credentials enter the temporary login Agent** — the configured CUA login Skill types caller-supplied credentials as system input, so those credentials enter that temporary Agent's model context and local Session history.
- **Reports use fixed artifacts** — `output/report.html`, `output/data.md`, and `output/data.json` are the only accepted report outputs.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
