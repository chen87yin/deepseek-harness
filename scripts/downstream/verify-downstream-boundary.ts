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

/** One obsolete fork-added media API found outside the downstream tree. */
export interface ObsoleteMediaApi {
  /** Repository-relative source path with forward slashes. */
  readonly path: string
  /** Obsolete API marker found in the source. */
  readonly marker: string
}

const DOWNSTREAM_PACKAGE_NAMES = new Set([
  '@deepseek-ai/dsh-credentials-keyring',
  '@deepseek-ai/dsh-tool-enterprise-media',
])
const DOWNSTREAM_PACKAGE_PREFIXES = [
  '@deepseek-ai/dsh-enterprise-',
  '@deepseek-ai/dsh-merchant-report',
] as const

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
  return DOWNSTREAM_PACKAGE_NAMES.has(name) || DOWNSTREAM_PACKAGE_PREFIXES.some(prefix => name.startsWith(prefix))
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
