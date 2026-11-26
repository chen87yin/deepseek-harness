# Agent Note: Downstream isolation and auditable upstream patches

Status: proposed

English | [中文](2026-11-26-downstream-isolation-and-auditable-upstream-patches.zh.md)

## Problem

The enterprise fork commits 424 changed paths against the `0.2.2-rc.3` baseline. Of those, 290 modify upstream files and only 56 are new files under `packages/downstream`. Every upstream release reopens conflicts in desktop branding, chat rendering, model settings, and generated catalogs. The enterprise capability is not separated from the upstream tree, and the unavoidable upstream edits are not individually visible or independently verifiable.

## Proposal

Split the fork into two layers and make the boundary mechanically checkable.

Downstream code lives only under `packages/downstream` and registers through Cordis rows, bundles, profiles, or documented extension points. Upstream merges may add files around it, but never edit it. A downstream package owns its configuration, README, tests, and snapshots.

Prefer an existing extension point before patching an upstream file. Branding, generated-media node registration, and generated tool views already have public slots and registries, so they move into downstream packages instead of becoming patches.

Every unavoidable edit to an upstream file lives as one numbered patch under `upstream-patches/`, sorted by concern. Each patch carries a header naming its stable id, the reason, the upstream extension point it replaces or requests, the verification command, and the files it touches. One patch changes one concern. A patch never edits `vendor/` or a generated catalog.

Video playback no longer requires the fork-added `ui-conversation.videoUrl` or `session-controller.fileAttachment`. A downstream package registers `GET|HEAD /api/enterprise-media` through `ctx.connection.fetch`, streams `ctx.attachments.readFileStream`, and serves browser byte ranges. The implemented route replaces both methods, so neither enters `upstream-patches/`.

Generated documentation, catalogs, graphs, lockfiles, and type lists are regenerated after an upstream merge. They are never hand-edited or patched.

The upstream update sequence is: fast-forward or merge the official baseline, run the owning generators, apply the numbered patches in order, run the focused checks, and record each patch that no longer applies as a separate adapt task. A patch that upstream can now serve through an extension point is deleted and its capability moved into `packages/downstream`.

## Acceptance criteria

- The extraction leaves no upstream modification outside `upstream-patches/`, `packages/downstream`, and generated artifacts.
- Every patch has a stable id, reason, owner, verification command, and at most one concern.
- A downstream authenticated route serves complete and ranged generated-video responses, and the Desktop client loads an actual generated video through that route.
- Reapplying every patch to the then-current upstream baseline succeeds after the documented generator sequence.
- A test merge against the latest upstream release reports no unexpected conflicting upstream file.
- Every downstream package has a README and test coverage; a model-visible change also has a keyless recorded-session snapshot.

## Alternatives considered

- **Keep the fork and merge per feature.** This preserves the current work, but the 290 upstream edits make every release merge cost proportional to the upstream churn.
- **Move enterprise code into a separate repository that depends on published DSH packages.** The code changes Electron admission, message rendering, and public interfaces that published packages do not expose, so the separate repository would still carry a parallel fork of the upstream surface.
- **Store only Git patches with no downstream package boundary.** Patches reduce merge noise, but without a boundary the enterprise capability keeps growing inside upstream packages and the patch set becomes the product definition.
- **Wait for upstream to add every required extension point before extracting.** This blocks the enterprise release on an unbounded upstream schedule, while the current conflicts continue.

## Risks

Patch context can rot when upstream changes the surrounding file. The manifest and ordered apply sequence make that failure explicit, but they do not remove the need to adapt each patch.

Desktop branding, installer assets, and the `hiddenProviderTagIds` setting have no complete extension point and remain in `upstream-patches/`. Generated-media node and tool-view registrations already have upstream slots. Video playback is provided by the downstream authenticated file route; an upstream change to attachment streaming or the connection fetch registry becomes one named adaptation task.

Binary assets cannot diff like text. The manifest records their purpose and the source that regenerates them, so a binary patch is replaced by an upstream path or a downstream asset as soon as one exists.

An upstream change can alter behavior without touching a patched file, for example by changing an authentication provider that an enterprise patch assumes. The update sequence therefore keeps the existing targeted tests and snapshots, not only the patch-apply result.
