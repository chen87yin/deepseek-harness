# Upstream patches

English | [中文](README.zh.md)

This directory stores the unavoidable edits to upstream files as ordered, independently reviewable patches. `manifest.json` is the authority for patch order, concern, ownership, reason, verification, file coverage, and generated outputs that must not be patched.

Maintainer rules live in [AGENTS.md](AGENTS.md). The verification command rejects unassigned or multiply assigned paths, missing or stale patch files, and a patch set that no longer matches the current diff from the recorded baseline.

The immutable `custom-upstream-base-0.2.3-alpha.4` tag names the official commit the patches target. Push the tag with the custom branch so a fresh clone can verify and apply the patch set.

Apply the complete set after checking out or merging the baseline:

```sh
pnpm exec tsx scripts/downstream/apply-upstream-patches.ts
```

Generate or refresh patch files only from an applied custom branch:

```sh
pnpm exec tsx scripts/downstream/generate-upstream-patches.ts
```

Verify that every patch is current, applies to the recorded baseline, and every changed upstream file has one owner:

```sh
pnpm exec tsx scripts/downstream/check-upstream-patches.ts
```

Generated catalogs, graphs, lockfiles, documentation projections, and acceptance snapshots are regenerated after patches apply. They are never hand-edited into a patch.
