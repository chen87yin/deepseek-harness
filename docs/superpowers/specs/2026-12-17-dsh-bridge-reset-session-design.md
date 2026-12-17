# DSH Bridge Reset Session

English | [中文](2026-12-17-dsh-bridge-reset-session-design.zh.md)

## Intent

Add `bridge.resetSession` so a local caller can return the Bridge to an idle state without knowing which login, report, browser, or retained post-close state remains.

## Contract

- The request uses the existing strict request envelope with empty `params`.
- The result is `{ reset: boolean }`. `false` means no Bridge interaction, browser, or operation was active; `true` means reset work completed.
- Reset cancels an active login or report operation and waits for it to settle, then closes the Bridge-owned Chrome and removes its copied profile.
- Reset clears Bridge memory to idle only after cancellation and cleanup complete.
- Cleanup failure preserves the existing browser and session state so the caller can retry. Chrome and profile failures keep `CHROME_CLOSE_FAILED` and `PROFILE_CLEANUP_FAILED`; other reset failures use `BRIDGE_RESET_FAILED`.
- Normal operations are rejected with `BRIDGE_SESSION_BUSY` while reset runs. Concurrent reset calls share the in-flight operation.

## Implementation

The protocol adds a strict empty parameters object and result type. `BridgeRuntime` owns a single in-flight reset promise as the concurrency guard, reuses the existing active-operation cancellation barrier, retains the browser until `closeSession` succeeds, and clears state only after that success. Runtime disposal waits for an in-flight reset before deciding whether cleanup remains.

## Non-goals

- No new `bridgeSessionId` parameter or per-session selective reset.
- No HTTP transport or protocol-version change.
- No recovery of Bridge work across process restarts.
