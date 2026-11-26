/** Manifest parsing, coverage, generation, and application for audited upstream patches. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** One concern-scoped upstream patch entry. */
export interface UpstreamPatchEntry {
  /** Stable order-bearing id. */
  readonly id: string
  /** Repository-relative patch path. */
  readonly file: string
  /** Human-readable title. */
  readonly title: string
  /** One behavior concern. */
  readonly concern: string
  /** Owning source area. */
  readonly owner: string
  /** Why upstream cannot provide this through an extension point. */
  readonly reason: string
  /** Downstream or upstream mechanism this patch complements. */
  readonly replaces: string
  /** Focused verification command. */
  readonly verify: string
  /** Source path patterns assigned to this patch. */
  readonly include: readonly string[]
  /** Source path patterns excluded after a broader include. */
  readonly exclude: readonly string[]
}

/** Audited upstream patch manifest. */
export interface UpstreamPatchManifest {
  /** Manifest schema generation. */
  readonly schemaVersion: number
  /** Official commit the patches target. */
  readonly baseline: string
  /** Repository tooling paths maintained directly rather than patched. */
  readonly tooling: readonly string[]
  /** Ordered patches, one concern each. */
  readonly patches: readonly UpstreamPatchEntry[]
  /** Paths regenerated after patch application rather than stored as patches. */
  readonly generated: readonly string[]
}

/** Coverage failure for one changed upstream path. */
export interface CoverageViolation {
  /** Repository-relative changed file. */
  readonly path: string
  /** Why coverage failed. */
  readonly reason: 'unassigned' | 'multiple patches'
  /** Patch ids claiming the file. */
  readonly patchIds: readonly string[]
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringArray(value: unknown, field: string): readonly string[] {
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
    throw new Error(`upstream patches: ${field} must be an array of strings`)
  }
  return value
}

function patchEntry(value: unknown): UpstreamPatchEntry {
  if (!record(value)) throw new Error('upstream patches: patch entry must be an object')
  for (const field of ['id', 'file', 'title', 'concern', 'owner', 'reason', 'replaces', 'verify'] as const) {
    if (typeof value[field] !== 'string' || value[field] === '') {
      throw new Error(`upstream patches: patch ${field} must be a nonempty string`)
    }
  }
  return {
    id: value.id as string,
    file: value.file as string,
    title: value.title as string,
    concern: value.concern as string,
    owner: value.owner as string,
    reason: value.reason as string,
    replaces: value.replaces as string,
    verify: value.verify as string,
    include: stringArray(value.include, 'patch include'),
    exclude: value.exclude === undefined ? [] : stringArray(value.exclude, 'patch exclude'),
  }
}

/**
 * Parse and validate an upstream patch manifest.
 * @param value - parsed JSON value.
 * @returns validated manifest.
 */
export function parseManifest(value: unknown): UpstreamPatchManifest {
  if (!record(value) || value.schemaVersion !== 1) {
    throw new Error('upstream patches: unsupported manifest schema')
  }
  if (typeof value.baseline !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/u.test(value.baseline)) {
    throw new Error('upstream patches: baseline must be a Git revision or tag')
  }
  if (!Array.isArray(value.patches) || value.patches.length === 0) {
    throw new Error('upstream patches: manifest must list at least one patch')
  }
  const patches = value.patches.map(patchEntry)
  const ids = new Set<string>()
  const files = new Set<string>()
  for (const patch of patches) {
    if (ids.has(patch.id)) throw new Error(`upstream patches: duplicate patch id ${patch.id}`)
    if (files.has(patch.file)) throw new Error(`upstream patches: duplicate patch file ${patch.file}`)
    ids.add(patch.id)
    files.add(patch.file)
    if (patch.include.length === 0) throw new Error(`upstream patches: ${patch.id} has no include paths`)
  }
  const ordered = [...patches].sort((left, right) => left.id.localeCompare(right.id))
  if (patches.some((patch, index) => patch.id !== ordered[index]?.id)) {
    throw new Error('upstream patches: patches must be ordered by id')
  }
  return {
    schemaVersion: 1,
    baseline: value.baseline,
    tooling: value.tooling === undefined ? [] : stringArray(value.tooling, 'tooling'),
    patches,
    generated: value.generated === undefined ? [] : stringArray(value.generated, 'generated'),
  }
}

/**
 * Match an exact path or a directory prefix ending in `/**`.
 * @param pattern - manifest pattern.
 * @param path - repository-relative file path.
 * @returns whether the path matches.
 */
export function matchesPath(pattern: string, path: string): boolean {
  return pattern.endsWith('/**')
    ? path.startsWith(pattern.slice(0, -2))
    : path === pattern
}

function managedPath(path: string, manifest: UpstreamPatchManifest): boolean {
  return path.startsWith('packages/downstream/')
    || path.startsWith('upstream-patches/')
    || path.startsWith('scripts/downstream/')
    || manifest.tooling.some(pattern => matchesPath(pattern, path))
    || manifest.generated.some(pattern => matchesPath(pattern, path))
}

/**
 * Assign every changed upstream file to exactly one patch.
 * @param changed - repository-relative paths changed from the baseline.
 * @param manifest - validated patch manifest.
 * @returns coverage violations.
 */
export function checkCoverage(
  changed: readonly string[],
  manifest: UpstreamPatchManifest,
): CoverageViolation[] {
  const violations: CoverageViolation[] = []
  for (const path of changed) {
    if (managedPath(path, manifest)) continue
    const patchIds = manifest.patches
      .filter(patch => patch.include.some(pattern => matchesPath(pattern, path))
        && !patch.exclude.some(pattern => matchesPath(pattern, path)))
      .map(patch => patch.id)
    if (patchIds.length === 0) violations.push({ path, reason: 'unassigned', patchIds })
    else if (patchIds.length > 1) violations.push({ path, reason: 'multiple patches', patchIds })
  }
  return violations
}

/**
 * Read and validate the repository's patch manifest.
 * @param root - repository root.
 * @returns validated manifest.
 */
export function loadManifest(root: string): UpstreamPatchManifest {
  return parseManifest(JSON.parse(readFileSync(join(root, 'upstream-patches', 'manifest.json'), 'utf8')))
}

/**
 * List files changed from the manifest baseline.
 * @param root - repository root.
 * @param manifest - validated manifest.
 * @returns repository-relative paths.
 */
export function changedFiles(root: string, manifest: UpstreamPatchManifest): string[] {
  const tracked = execFileSync('git', ['diff', '--name-only', manifest.baseline], {
    cwd: root,
    encoding: 'utf8',
  }).split(/\r?\n/u).filter(line => line !== '')
  const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
  }).split(/\r?\n/u).filter(line => line !== '')
  return [...new Set([...tracked, ...untracked])].sort()
}

function filesForPatch(
  changed: readonly string[],
  manifest: UpstreamPatchManifest,
  patch: UpstreamPatchEntry,
): string[] {
  return changed.filter(path => patch.include.some(pattern => matchesPath(pattern, path))
    && !patch.exclude.some(pattern => matchesPath(pattern, path))
    && !managedPath(path, manifest))
}

/**
 * Generate every manifest patch from the applied branch diff.
 * @param root - repository root.
 * @param manifest - validated manifest.
 * @param changed - current changed paths, used by tests and explicit callers.
 * @returns generated files in patch order.
 */
export function generatePatches(
  root: string,
  manifest: UpstreamPatchManifest,
  changed = changedFiles(root, manifest),
): string[] {
  const violations = checkCoverage(changed, manifest)
  if (violations.length > 0) {
    throw new Error(`upstream patches: coverage failed\n${violations.map(item => `${item.reason}: ${item.path} [${item.patchIds.join(', ')}]`).join('\n')}`)
  }
  const written: string[] = []
  mkdirSync(join(root, 'upstream-patches', 'patches'), { recursive: true })
  for (const patch of manifest.patches) {
    const files = filesForPatch(changed, manifest, patch)
    if (files.length === 0) throw new Error(`upstream patches: ${patch.id} matches no changed files`)
    const untracked = new Set(execFileSync('git', ['ls-files', '--others', '--exclude-standard'], {
      cwd: root,
      encoding: 'utf8',
    }).split(/\r?\n/u).filter(line => line !== ''))
    const intent = files.filter(file => untracked.has(file))
    for (let index = 0; index < intent.length; index += 80) {
      execFileSync('git', ['add', '-N', '--', ...intent.slice(index, index + 80)], { cwd: root })
    }
    const diff = execFileSync('git', [
      'diff', '--binary', '--no-ext-diff', '--full-index', manifest.baseline, '--', ...files,
    ], { cwd: root, maxBuffer: 128 * 1024 * 1024 })
    if (diff.byteLength === 0) throw new Error(`upstream patches: ${patch.id} has an empty diff`)
    const header = [
      `# Upstream patch: ${patch.id}`,
      `# Title: ${patch.title}`,
      `# Concern: ${patch.concern}`,
      `# Owner: ${patch.owner}`,
      `# Reason: ${patch.reason}`,
      `# Replaces: ${patch.replaces}`,
      `# Verify: ${patch.verify}`,
      '',
    ].join('\n')
    writeFileSync(join(root, 'upstream-patches', patch.file), Buffer.concat([Buffer.from(header), diff]))
    written.push(patch.file)
  }
  return written
}

/**
 * Apply all manifest patches in order to the current worktree.
 * @param root - repository root.
 * @param manifest - validated manifest.
 */
export function applyPatches(root: string, manifest: UpstreamPatchManifest): void {
  for (const patch of manifest.patches) {
    const path = join(root, 'upstream-patches', patch.file)
    if (!existsSync(path)) throw new Error(`upstream patches: missing patch file ${patch.file}`)
    execFileSync('git', ['apply', '--check', '--binary', path], { cwd: root, stdio: 'inherit' })
    execFileSync('git', ['apply', '--binary', path], { cwd: root, stdio: 'inherit' })
  }
}
