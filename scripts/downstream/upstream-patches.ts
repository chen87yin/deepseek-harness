/** Manifest parsing, coverage, generation, and application for audited upstream patches. */
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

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

/** One manifest patch rendered from the current upstream diff. */
export interface RenderedUpstreamPatch {
  /** Manifest entry that owns the rendered patch. */
  readonly entry: UpstreamPatchEntry
  /** Complete patch bytes, including the audit header. */
  readonly bytes: Buffer
}

/** Failure to keep a stored patch byte-identical to its current upstream diff. */
export interface PatchFreshnessViolation {
  /** Repository-relative patch path from the manifest. */
  readonly file: string
  /** Why the stored patch is not current. */
  readonly reason: 'missing' | 'stale'
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringArrayValue(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

function stringArray(value: unknown, field: string): readonly string[] {
  if (!stringArrayValue(value)) {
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
 * List changed paths that need audited upstream-patch ownership.
 * @param changed - repository-relative changed paths.
 * @param manifest - validated patch manifest.
 * @returns changed paths outside downstream-owned, tooling, and generated paths.
 */
export function upstreamChangedFiles(
  changed: readonly string[],
  manifest: UpstreamPatchManifest,
): string[] {
  return changed.filter(path => !managedPath(path, manifest))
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
  for (const path of upstreamChangedFiles(changed, manifest)) {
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
  return [...new Set([...tracked, ...untrackedFiles(root)])].sort()
}

function untrackedFiles(root: string): string[] {
  return execFileSync('git', ['ls-files', '--others', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
  }).split(/\r?\n/u).filter(line => line !== '')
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

function withRepositoryIndexCopy<T>(
  root: string,
  manifest: UpstreamPatchManifest,
  changed: readonly string[],
  action: (env: NodeJS.ProcessEnv) => T,
): T {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-upstream-patches-'))
  try {
    const sourceIndex = execFileSync('git', ['rev-parse', '--git-path', 'index'], {
      cwd: root,
      encoding: 'utf8',
    }).trim()
    const targetIndex = join(directory, 'index')
    copyFileSync(resolve(root, sourceIndex), targetIndex)
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      GIT_INDEX_FILE: targetIndex,
    }
    const untracked = new Set(untrackedFiles(root))
    const files = [...new Set(manifest.patches.flatMap(patch => filesForPatch(changed, manifest, patch)))]
      .filter(path => untracked.has(path))
    for (let index = 0; index < files.length; index += 80) {
      execFileSync('git', ['add', '-N', '--', ...files.slice(index, index + 80)], { cwd: root, env })
    }
    return action(env)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

function patchHeader(patch: UpstreamPatchEntry): Buffer {
  return Buffer.from([
    `# Upstream patch: ${patch.id}`,
    `# Title: ${patch.title}`,
    `# Concern: ${patch.concern}`,
    `# Owner: ${patch.owner}`,
    `# Reason: ${patch.reason}`,
    `# Replaces: ${patch.replaces}`,
    `# Verify: ${patch.verify}`,
    '',
  ].join('\n'))
}

/**
 * Render every manifest patch from the current upstream diff without changing the repository index.
 * @param root - repository root.
 * @param manifest - validated patch manifest.
 * @param changed - current changed paths, used by tests and explicit callers.
 * @returns manifest entries with their expected complete patch bytes in patch order.
 */
export function renderPatches(
  root: string,
  manifest: UpstreamPatchManifest,
  changed = changedFiles(root, manifest),
): RenderedUpstreamPatch[] {
  const violations = checkCoverage(changed, manifest)
  if (violations.length > 0) {
    throw new Error(`upstream patches: coverage failed\n${violations.map(item => `${item.reason}: ${item.path} [${item.patchIds.join(', ')}]`).join('\n')}`)
  }
  return withRepositoryIndexCopy(root, manifest, changed, env => manifest.patches.map((patch) => {
    const files = filesForPatch(changed, manifest, patch)
    if (files.length === 0) throw new Error(`upstream patches: ${patch.id} matches no changed files`)
    const diff = execFileSync('git', [
      'diff', '--binary', '--no-ext-diff', '--full-index', manifest.baseline, '--', ...files,
    ], { cwd: root, env, maxBuffer: 128 * 1024 * 1024 })
    if (diff.byteLength === 0) throw new Error(`upstream patches: ${patch.id} has an empty diff`)
    return { entry: patch, bytes: Buffer.concat([patchHeader(patch), diff]) }
  }))
}

/**
 * Verify that every stored patch exists and exactly matches its current upstream diff.
 * @param root - repository root.
 * @param manifest - validated patch manifest.
 * @param changed - current changed paths, used by tests and explicit callers.
 * @returns stale or missing patches in manifest order.
 */
export function checkPatchFreshness(
  root: string,
  manifest: UpstreamPatchManifest,
  changed = changedFiles(root, manifest),
): PatchFreshnessViolation[] {
  const violations: PatchFreshnessViolation[] = []
  for (const rendered of renderPatches(root, manifest, changed)) {
    const path = join(root, 'upstream-patches', rendered.entry.file)
    if (!existsSync(path)) {
      violations.push({ file: rendered.entry.file, reason: 'missing' })
    } else if (!readFileSync(path).equals(rendered.bytes)) {
      violations.push({ file: rendered.entry.file, reason: 'stale' })
    }
  }
  return violations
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
  const written: string[] = []
  mkdirSync(join(root, 'upstream-patches', 'patches'), { recursive: true })
  for (const rendered of renderPatches(root, manifest, changed)) {
    writeFileSync(join(root, 'upstream-patches', rendered.entry.file), rendered.bytes)
    written.push(rendered.entry.file)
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
