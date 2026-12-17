# DSH Bridge Reset Session Implementation Plan

English | [中文](2026-12-17-dsh-bridge-reset-session.zh.md)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `bridge.resetSession` so callers can cancel active work, release Bridge-owned Chrome and profile storage, and restore the Bridge to idle.

**Architecture:** Extend the existing strict protocol and `BridgeRuntime`. A single in-flight reset promise blocks normal operations and shares concurrent reset calls. The runtime cancels and awaits the active Agent, closes any owned Chrome, and clears state only after cleanup succeeds.

**Tech Stack:** TypeScript, Zod, Vitest, Windows Named Pipe JSON protocol.

**Spec:** `docs/superpowers/specs/2026-12-17-dsh-bridge-reset-session-design.md`

## Global Constraints

- Keep `protocolVersion` at `1` and preserve the existing response envelope.
- Keep `bridge.resetSession` parameters strict and empty.
- Preserve existing stable cleanup errors and never report success after failed cleanup.
- Keep the package README English and Chinese variants paired and update the existing Bridge design document with the current method contract.

## Review Focus

- Reset called during login or report must not resolve before the original operation settles.
- A failed Chrome or profile cleanup must leave state retryable and must not block the next reset or operation after a later success.
- Reset invoked while already idle must be a no-op returning `false`; reset of a retained `browser-closed` interaction must clear it and return `true`.
- Concurrent reset calls must not close the same browser twice, and normal work must not enter between cancellation and cleanup.
- Runtime disposal during reset must not race the same browser cleanup.

---

### Task 1: Protocol and stable reset error

**Files:**
- Modify: `packages/downstream/ecom-agent-bridge/src/protocol.ts`
- Modify: `packages/downstream/ecom-agent-bridge/src/error.ts`
- Test: `packages/downstream/ecom-agent-bridge/tests/protocol.spec.ts`

**Interfaces:**
- Consumes: existing strict request envelope, `BRIDGE_METHODS`, `BridgeMethodResult`, and `BRIDGE_ERROR_CODES`.
- Produces: `bridge.resetSession` with `{}` parameters and `BridgeResetSessionResult = { reset: boolean }`; `BRIDGE_RESET_FAILED`.

- [x] **Step 1: Write failing protocol tests** asserting the sixth method, strict empty parameters, result shape, and the fourteen-code error list including `BRIDGE_RESET_FAILED`.
- [x] **Step 2: Run `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/protocol.spec.ts` and verify the new assertions fail because the method and error code are absent.**
- [x] **Step 3: Add the strict schema, result type, method mapping, and fixed error message.**
- [x] **Step 4: Re-run the protocol test and verify it passes.**

### Task 2: Runtime reset behavior and concurrency

**Files:**
- Modify: `packages/downstream/ecom-agent-bridge/src/bridge.ts`
- Test: `packages/downstream/ecom-agent-bridge/tests/bridge.spec.ts`

**Interfaces:**
- Consumes: Task 1 `bridge.resetSession` protocol type and `BRIDGE_RESET_FAILED`; existing `ActiveOperation.cancel()` and `ChromeManagerPort.closeSession()`.
- Produces: `BridgeRuntime.resetSession(): Promise<BridgeResetSessionResult>`.

- [x] **Step 1: Write failing tests for idle `{ reset: false }`, open-browser cleanup `{ reset: true }`, retained `browser-closed` cleanup, active login cancellation/wait, active report cancellation/wait, cleanup failure retaining state and allowing retry, concurrent reset coalescing, normal-operation blocking during reset, and disposal waiting for reset.**
- [x] **Step 2: Run `pnpm exec vitest run packages/downstream/ecom-agent-bridge/tests/bridge.spec.ts` and verify the new tests fail because reset is unavailable.**
- [x] **Step 3: Add the reset guard/promise, dispatch case, cancel-and-wait ordering, stable error mapping, successful idle transition, and disposal coordination. Ensure login cancellation waits for settlement even when cancellation control fails.**
- [x] **Step 4: Re-run the bridge test and verify it passes.**

### Task 3: Documentation and final contract

**Files:**
- Modify: `packages/downstream/ecom-agent-bridge/README.md`
- Modify: `packages/downstream/ecom-agent-bridge/README.zh.md`
- Modify: `packages/downstream/ecom-agent-bridge/README.i18n.yaml`
- Modify: `docs/superpowers/specs/2026-12-16-dsh-agent-bridge-design.md`

**Interfaces:**
- Consumes: the verified protocol and runtime contract from Tasks 1 and 2.
- Produces: current package and design documentation for `bridge.resetSession`.

- [x] **Step 1: Document reset parameters, result, cancellation, cleanup, `false`, failure retention, and the new stable error in both README languages and the Bridge design document.**
- [x] **Step 2: Re-record the README pairing with `pnpm run verify-translation-pairing --write packages/downstream/ecom-agent-bridge/README.md`.**
- [x] **Step 3: Run the package tests, protocol tests, typecheck, lint, duplication, translation pairing, and documentation checks selected by `dsh-pre-push-checks`.**
