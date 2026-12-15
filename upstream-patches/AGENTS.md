# AGENTS.md — Audited upstream patches

These rules apply to `upstream-patches/**`.

- **Use an extension point first.** Add a patch only when no documented Cordis, profile, bundle, slot, or package extension point can implement the behavior under `packages/downstream`.
- **Assign every changed upstream path once.** `manifest.json` must name one patch for each changed path outside the downstream-owned tree. Broad patterns must exclude paths owned by another patch.
- **State the audit facts.** Every entry records its concern, owner, reason, replaced downstream mechanism, focused verification command, and exact path ownership.
- **Never hand-edit patch files.** Update `manifest.json`, apply the custom tree, and run `pnpm run generate-upstream-patches`. The generated file must contain the complete diff from the recorded official baseline, including its audit header.
- **Do not patch generated outputs.** Catalogs, graphs, lockfiles, documentation projections, and snapshots are regenerated after patches apply and belong in `manifest.json`'s `generated` list.
- **Advance the baseline deliberately.** After merging an official update, move the immutable baseline tag to that official commit, reapply or adapt every patch, regenerate artifacts, and run the focused checks.

Verify the complete set before committing:

```sh
pnpm run verify-upstream-patches
```
