/** Reject downstream-owned packages placed inside upstream package groups. */
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

/** One package that violates the downstream source boundary. */
export interface BoundaryViolation {
  /** Declared npm package name. */
  readonly packageName: string
  /** Repository-relative package directory with forward slashes. */
  readonly path: string
  /** Why this placement is invalid. */
  readonly reason: string
}

const DOWNSTREAM_PACKAGE_NAMES = new Set([
  '@deepseek-ai/dsh-credentials-keyring',
  '@deepseek-ai/dsh-tool-enterprise-media',
])
const DOWNSTREAM_PACKAGE_PREFIX = '@deepseek-ai/dsh-enterprise-'

async function manifests(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const found: string[] = []
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === 'node_modules' || entry.name === 'lib') continue
    const path = join(directory, entry.name)
    if (entry.name === 'downstream' && directory.endsWith(`${sep}packages`)) continue
    try {
      await readFile(join(path, 'package.json'))
      found.push(path)
      continue
    } catch {
      found.push(...await manifests(path))
    }
  }
  return found
}

function downstreamOwned(name: string): boolean {
  return DOWNSTREAM_PACKAGE_NAMES.has(name) || name.startsWith(DOWNSTREAM_PACKAGE_PREFIX)
}

/**
 * Find downstream-owned packages outside the dedicated source directory.
 * @param root - repository root containing `packages/`.
 * @returns violations ordered by package path.
 */
export async function verifyDownstreamBoundary(root: string): Promise<BoundaryViolation[]> {
  const packagesRoot = join(root, 'packages')
  const violations: BoundaryViolation[] = []
  for (const directory of await manifests(packagesRoot)) {
    const manifest: unknown = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'))
    if (typeof manifest !== 'object' || manifest === null || !('name' in manifest)
      || typeof manifest.name !== 'string' || !downstreamOwned(manifest.name)) continue
    violations.push({
      packageName: manifest.name,
      path: relative(root, directory).split(sep).join('/'),
      reason: 'downstream-owned packages must live under packages/downstream',
    })
  }
  return violations.sort((left, right) => left.path.localeCompare(right.path))
}

if (import.meta.main) {
  const violations = await verifyDownstreamBoundary(process.cwd())
  for (const violation of violations) {
    console.error(`${violation.path}: ${violation.packageName}: ${violation.reason}`)
  }
  if (violations.length > 0) process.exitCode = 1
}
