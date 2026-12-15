# AGENTS.md — Downstream packages

These rules apply to `packages/downstream/**` and supplement the [package rules](../AGENTS.md).

- **Own deployment behavior here.** Put downstream business rules, configuration, tests, READMEs, and snapshots in the package that implements them.
- **Use official extension points.** Register through Cordis services, events, bundles, profiles, slots, or other documented contracts. Do not copy an upstream package into this group to fork its implementation.
- **Keep upstream packages unchanged.** When an unavoidable upstream edit is required, record it under `upstream-patches/`; never place the edit directly in an upstream package without manifest ownership.
- **Name packages for their role.** The verifier derives ownership from the package's location relative to the recorded official baseline, so a new package name does not require a verifier allowlist.

Before completing package work, run:

```sh
pnpm run verify-downstream-boundary
pnpm run verify-upstream-patches
```
