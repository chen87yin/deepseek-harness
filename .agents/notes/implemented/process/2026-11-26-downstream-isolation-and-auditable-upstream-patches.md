# Agent Note: Downstream isolation and auditable upstream patches

Status: implemented

English | [中文](2026-11-26-downstream-isolation-and-auditable-upstream-patches.zh.md)

## Problem

The enterprise fork changed hundreds of official paths. Every upstream release reopened conflicts in desktop branding, chat rendering, model settings, authentication, and generated catalogs. The enterprise capability was mixed into the upstream tree, so reviewers could not isolate downstream ownership from unavoidable upstream edits.

## Decision

Downstream runtime code lives under `packages/downstream` and registers through Cordis rows, bundles, profiles, or documented extension points. Upstream merges may add files around that tree but never edit it directly. Each downstream package owns its configuration, README, tests, and snapshots.

Unavoidable upstream edits live in the ordered patches under `upstream-patches/`. `manifest.json` assigns every changed upstream path to one concern and records its owner, reason, verification command, and replacement. The immutable `custom-upstream-base-0.2.3-alpha.4` tag names the official baseline. `pnpm exec tsx scripts/downstream/apply-upstream-patches.ts` applies the set; `check-upstream-patches.ts` rejects missing, duplicate, stale, or non-applying ownership.

Root and subtree agent instructions require an extension-point, downstream-package, or audited-patch decision before behavior changes. `pnpm run hygiene` and the CI static checks run `verify-downstream-boundary` and `verify-upstream-patches`. The pre-commit hook runs the same checks. The boundary check derives new package ownership from the diff against the recorded official baseline, and the patch check compares each stored patch byte-for-byte with the current upstream diff before verifying that it applies.

The extraction moved the OS keyring provider, enterprise brand, generated-media UI, and enterprise model startup into downstream packages. The authenticated `/api/enterprise-media` route streams `ctx.attachments.readFileStream` bytes with Range support, so the retired `session-controller.fileAttachment`, `UiConversation.videoUrl`, and base64 video transport are not patched.

Generated catalogs, graphs, lockfiles, documentation projections, and acceptance snapshots are regenerated after patches apply. They are never hand-edited into a patch or carried as upstream source edits.

## Verified workflow

The accepted update sequence is: check out the tagged official baseline, merge the official update, apply patches in manifest order, regenerate all owned artifacts, and run the focused checks. A patch that no longer applies becomes one named adaptation task. A capability that upstream now exposes through an extension point is removed from patches and moved into `packages/downstream`.

## Alternatives considered

- **Keep the fork and merge per feature.** This preserves old commits, but every release pays conflict cost proportional to the mixed upstream surface.
- **Move enterprise code into a separate repository that depends on published DSH packages.** The code changes Electron admission, message rendering, and public interfaces that published packages do not expose.
- **Store Git patches without a downstream package boundary.** Patches reduce merge noise, but the capability would keep growing inside upstream packages and the patch set would become the product definition.
- **Wait for upstream to add every required extension point.** This blocks releases on an unbounded upstream schedule.

## Verification

The isolated applied worktree passed 202 downstream tests, 21 documentation gates, typecheck, artifact build, `build:check`, dependency-policy verification, and patch coverage. A live Desktop run loaded an actual generated `video/mp4`, returned `200` for the complete 2,760,557-byte body, returned `206` for `bytes=0-31`, and decoded a 1440×1440, 2.02-second video to `readyState=4`.

## Consequences

Patch context can rot when upstream changes surrounding files. The manifest and ordered apply sequence make that failure explicit, but each affected patch still needs adaptation. Binary assets retain their purpose and regeneration source in the patch review so an upstream path or downstream asset can replace them.

Desktop branding, installer assets, the desktop authentication shell, and `hiddenProviderTagIds` still require patches because no complete extension point exists. Changes outside patched files can also break behavior, so targeted tests and live acceptance remain mandatory after every upstream merge.
