/** Reject new packages outside the downstream directory and obsolete upstream media APIs. */
import { execFileSync } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { loadManifest } from './upstream-patches.ts'

/** One package that violates the downstream source boundary. */
export interface BoundaryViolation {
  /** Declared npm package name. */
  readonly packageName: string
  /** Repository-relative package directory with forward slashes. */
  readonly path: string
  /** Why this placement is invalid. */
  readonly reason: string
}

/** One obsolete fork-added media API found outside the downstream tree. */
export interface ObsoleteMediaApi {
  /** Repository-relative source path with forward slashes. */
  readonly path: string
  /** Obsolete API marker found in the source. */
  readonly marker: string
}

/** Inputs that let callers provide baseline package paths without reading Git. */
export interface DownstreamBoundaryOptions {
  /** Repository-relative `package.json` paths present in the recorded official baseline. */
  readonly baselinePackagePaths?: ReadonlySet<string>
}

interface PackageManifest {
  readonly packageName: string
  readonly path: string
  readonly manifestPath: string
}

async function packageManifests(packagesRoot: string): Promise<PackageManifest[]> {
  const found: PackageManifest[] = []
  for (const group of await readdir(packagesRoot, { withFileTypes: true })) {
    if (!group.isDirectory() || group.name === 'downstream' || group.name === 'node_modules') continue
    const groupDirectory = join(packagesRoot, group.name)
    for (const entry of await readdir(groupDirectory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const directory = join(groupDirectory, entry.name)
      let source: string
      try {
        source = await readFile(join(directory, 'package.json'), 'utf8')
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') continue
        throw error
      }
      const manifest: unknown = JSON.parse(source)
      if (typeof manifest !== 'object' || manifest === null || !('name' in manifest)
        || typeof manifest.name !== 'string') continue
      const path = relative(packagesRoot, directory).split(sep).join('/')
      found.push({
        packageName: manifest.name,
        path: `packages/${path}`,
        manifestPath: `packages/${path}/package.json`,
      })
    }
  }
  return found
}

function baselinePackagePaths(root: string, baseline: string): Set<string> {
  const output = execFileSync('git', ['ls-tree', '-r', '--name-only', baseline, '--', 'packages'], {
    cwd: root,
    encoding: 'utf8',
  })
  return new Set(output.split(/\r?\n/u).filter(path =>
    /^packages\/[^/]+\/[^/]+\/package\.json$/u.test(path) && !path.startsWith('packages/downstream/')))
}

/**
 * Find packages added outside the dedicated downstream directory since the recorded official baseline.
 * @param root - repository root containing `packages/`.
 * @param options - optional preloaded baseline package paths for isolated tests.
 * @returns violations ordered by package path.
 */
export async function verifyDownstreamBoundary(
  root: string,
  options: DownstreamBoundaryOptions = {},
): Promise<BoundaryViolation[]> {
  const packagesRoot = join(root, 'packages')
  const baseline = options.baselinePackagePaths
    ?? baselinePackagePaths(root, loadManifest(root).baseline)
  const violations: BoundaryViolation[] = []
  for (const manifest of await packageManifests(packagesRoot)) {
    if (baseline.has(manifest.manifestPath)) continue
    violations.push({
      packageName: manifest.packageName,
      path: manifest.path,
      reason: 'new packages must live under packages/downstream unless the recorded official baseline already contains them',
    })
  }
  return violations.sort((left, right) => left.path.localeCompare(right.path))
}

const OBSOLETE_MEDIA_APIS = [
  'session/fileAttachment',
  'readFileAttachment',
  'videoUrl(',
  'peekVideoUrl',
  "VideoAttachmentRef } from '@deepseek-ai/dsh-attachment'",
] as const

async function sourceFiles(directory: string): Promise<string[]> {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  const found: string[] = []
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'lib' || entry.name === '.desktop-build') continue
    const path = join(directory, entry.name)
    if (entry.isDirectory()) found.push(...await sourceFiles(path))
    else if (entry.isFile() && /\.(?:ts|tsx)$/u.test(entry.name)) found.push(path)
  }
  return found
}

/**
 * Find superseded film transport APIs outside downstream-owned source.
 * @param root - repository root.
 * @returns obsolete markers ordered by path and marker.
 */
export async function verifyObsoleteMediaApis(root: string): Promise<ObsoleteMediaApi[]> {
  const found: ObsoleteMediaApi[] = []
  for (const tree of ['apps', 'packages']) {
    for (const path of await sourceFiles(join(root, tree))) {
      const relativePath = relative(root, path).split(sep).join('/')
      if (relativePath.startsWith('packages/downstream/')) continue
      const text = await readFile(path, 'utf8')
      for (const marker of OBSOLETE_MEDIA_APIS) {
        if (text.includes(marker)) found.push({ path: relativePath, marker })
      }
    }
  }
  return found.sort((left, right) => left.path.localeCompare(right.path) || left.marker.localeCompare(right.marker))
}

if (import.meta.main) {
  const violations = await verifyDownstreamBoundary(process.cwd())
  for (const violation of violations) {
    console.error(`${violation.path}: ${violation.packageName}: ${violation.reason}`)
  }
  const obsolete = await verifyObsoleteMediaApis(process.cwd())
  for (const item of obsolete) console.error(`${item.path}: obsolete media API ${item.marker}`)
  if (violations.length > 0 || obsolete.length > 0) process.exitCode = 1
}
