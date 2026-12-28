# Multi-shop configuration design

English | [中文](2026-12-27-multi-shop-configuration-design.zh.md)

Status: approved.

## Summary

Add a `Multi-shop configuration` section to Settings so collection tasks know which shop account to use and which business data to collect. It stores shop selection, collection configuration, platform password, and schedule together in one SQLite-backed storage-domain record. At task trigger time, the task invokes the existing independent login skill and then invokes the existing `dsh-chrome` platform queries after login succeeds.

## Intent

Platform queries already use `dsh-chrome`, but the operator currently opens the browser and logs in manually. Multi-shop configuration lets a task identify the configured shop and pass its saved platform account and password to the independent login skill. The skill owns browser login, verification, and the resulting browser session; this feature does not duplicate those behaviors.

## Goals

- Add, edit, enable, disable, and delete shop configurations used by collection tasks.
- Store platform, account type, shop name, login account, selected collection categories, and enabled state.
- Save each platform login password in the SQLite-backed shop record and never return it to the Client after submission.
- Filter and search the configured shops by platform, shop name, account, and account type.
- Configure which supported collection categories a shop task requests.
- Let manual and scheduled task triggers invoke the login skill first and the existing `dsh-chrome` queries only after login succeeds.
- Keep `dsh-chrome`, the login skill, and the Schedule service as the owners of their existing behavior.

## Non-goals

- Implement or control platform login, CAPTCHA handling, device confirmation, browser lifecycle, or login-skill decisions.
- Persist or display login state, Cookies, Tokens, sessions, account digests, or login results; login status is only a temporary page result.
- Manage Chrome or other browsers beyond checking whether Google Chrome is installed.
- Implement platform APIs, data normalization, report generation, or query result storage.
- Change the existing `dsh-chrome` query operations.
- Use `ecom-agent-bridge` or merchant reports.

## Responsibilities

### Multi-shop configuration

Multi-shop configuration owns the local list of shop entries, the selection of collection categories, and the saved platform password. It provides one stable lookup model for the collection-trigger flow. It does not persist login status and does not run login when a config is saved or edited.

The form writes a new or replacement password into the same SQLite-backed shop record and never reads it back into the editor. At collection trigger time, the Host passes the selected shop's saved account and password to the independent login skill. Client projections exclude the password.

### Independent login skill

The login skill owns the complete login attempt. It receives the selected shop's platform, login account, and saved password and completes any verification. It owns all browser interaction and any session state. No reusable login result is written into the shop configuration.

### `dsh-chrome`

`dsh-chrome` continues to own platform API queries and their result contracts. Multi-shop configuration does not call browser internals or reproduce query logic. A task invokes the configured login skill before asking the existing `dsh-chrome` tools to query the selected categories.

### Schedule service

The existing Schedule service owns persistence, recurrence, delivery, and missed-run behavior. A multi-shop collection task is an ordinary scheduled task whose instruction identifies the selected shops and categories, invokes the login skill, and calls the existing platform queries after login succeeds.

## User experience

### Settings page

The Settings navigation item is `Multi-shop configuration`. The page provides the title, a short explanation, and `Add account`.

Platform tabs show `All` and the configured platform names with counts. Search covers shop name, login account, platform label, and account-type label. The list shows shop name, scheduled collection, temporary login state, and row actions for editing and deletion.

Entering the page performs one read-only login-status check per visible shop through the existing login integration. The result is held only in the current page model and is removed when the page closes. Detection never triggers login, starts the login skill, runs in the background, or writes to the shop record. A failed or unavailable check is shown as unavailable, not as logged in.

The shared collection card shows the current task schedule and `Adjust collection task`. Editing the schedule updates the related Schedule task through the existing Schedule integration. The page keeps list edits through the existing explicit save action and preserves drafts after a failed write.

### Add and edit shop

The editor replaces the list inside the Settings content area and returns without closing Settings. Required fields are platform, account type, shop name, login account, and password for creation. Editing leaves the password blank and keeps the saved password unless the user enters a replacement. The saved password is never returned to the editor.

The collection section contains `Enable scheduled collection` and the collection categories available from the installed platform integrations. At least one category is required when scheduled collection is enabled. Saving the shop does not trigger login.

### Triggering collection

Manual collection and scheduled collection use the same flow. The trigger selects one or more enabled shops and their configured categories, invokes the independent login skill for each shop, and calls the existing `dsh-chrome` query tools for those categories only after the login skill reports success.

If the login skill asks the user to verify an account or does not complete login, the query step is not called. This feature displays only the task-level outcome supplied by the task runner; it does not record or interpret a reusable login state.

### Google Chrome detection

The page detects whether Google Chrome is installed and reads its version. It lists only Google Chrome with installed and version information and provides `Rescan` to repeat Host-side discovery. Detection never executes Chrome on Windows or macOS; it reads executable/bundle metadata instead. Detection reads no profiles, cookies, history, extensions, or open tabs and grants no browser-control capability.

## Data and ownership

A stored shop record contains a generated ID, platform ID, account-type ID, shop name, login account, password, selected category IDs, enabled state, and timestamps. Client projections omit the password; no Cookie, Token, login status, browser target, or query result is stored.

The complete shop state is one versioned, schema-validated `shop_management` storage-domain record routed to SQLite in normal single-Host deployments. Writes replace that record atomically and are serialized by the domain write chain and service mutation queue. The Schedule service owns external task persistence. The login skill owns the current login attempt and browser session. `dsh-chrome` owns browser, platform, and query state.

Collection output remains the ordinary output of the existing `dsh-chrome` tools and the conversation or task that invoked them. This feature adds no result database.

## Failure behavior

- Missing login skill, unavailable platform query, or invalid category selection is reported before the task starts.
- Missing or unwritable password storage prevents a create, replacement, or triggered login without exposing the password.
- Saving a shop never invokes login and never produces a login state.
- A failed login stops that task before platform queries; the shop record remains unchanged.
- A login-skill verification request is handled entirely by that skill and task flow.
- A failed schedule update leaves the previous Schedule task unchanged.
- Removing a shop retains historical task output and Sessions owned by existing systems.

## Acceptance criteria

- Settings contains one `Multi-shop configuration` section and no new main-panel entry.
- Users can add, edit, enable, disable, search, filter, and delete shop configuration records.
- Platform passwords are stored in the SQLite-backed shop record, can be replaced without reading the old value, and are excluded from Client responses, logs, Sessions, and error messages.
- Saved shop records contain no password, login state, Cookie, Token, browser target, or query result.
- Entering the Settings page performs one read-only login-status check per visible shop; the result is not persisted and no login is triggered.
- The page detects whether Google Chrome is installed and its version, with an explicit rescan action.
- Saving or editing a shop never triggers login.
- Manual and scheduled triggers invoke the independent login skill first; existing `dsh-chrome` queries run only after that skill reports success.
- Scheduled persistence and execution stay with the existing Schedule service.
- `dsh-chrome` query operations and the login skill are consumed through their existing boundaries without duplicating or changing their behavior.
- No dependency on `ecom-agent-bridge` or merchant reports is introduced.
- Runtime changes remain under `packages/downstream`; focused UI, Host, boundary, and documentation checks pass.
