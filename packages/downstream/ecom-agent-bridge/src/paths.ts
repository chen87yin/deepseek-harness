/** Canonical Windows path containment used by bridge-owned directories. */

import { realpath, stat } from 'node:fs/promises'
import { win32 } from 'node:path'
import { HarnessError } from '@deepseek-ai/dsh-error'

/** Internal failure raised when a configured path escapes or has the wrong kind. */
export class BridgePathError extends HarnessError {
  /** @param options - preserved filesystem reason. */
  constructor(options?: ErrorOptions) {
    super('Path is not an allowed existing file or directory', 'BRIDGE_PATH_INVALID', options)
  }
}

/**
 * Compare Windows paths with the case behavior Bridge deployments require.
 * @param left - canonical or configured Windows path.
 * @param right - canonical or configured Windows path.
 * @returns whether both paths name the same location.
 */
export function sameWindowsPath(left: string, right: string): boolean {
  return win32.resolve(left).toLowerCase() === win32.resolve(right).toLowerCase()
}

async function canonicalExisting(path: string): Promise<string> {
  if (!win32.isAbsolute(path)) throw new BridgePathError()
  try {
    return await realpath(path)
  } catch (error) {
    throw new BridgePathError({ cause: error })
  }
}

function isCanonicalWithin(root: string, candidate: string): boolean {
  const relative = win32.relative(
    win32.resolve(root).toLowerCase(),
    win32.resolve(candidate).toLowerCase(),
  )
  return relative !== '..' && !relative.startsWith(`..${win32.sep}`) && !win32.isAbsolute(relative)
}

/**
 * Resolve an existing candidate and require its canonical target to stay inside a configured root.
 * @param root - configured absolute containment root.
 * @param candidate - requested file or directory.
 * @param mode - required filesystem object kind.
 * @returns the canonical candidate path.
 */
export async function containedPath(
  root: string,
  candidate: string,
  mode: 'directory' | 'file',
): Promise<string> {
  const canonicalRoot = await canonicalExisting(root)
  if (!win32.isAbsolute(candidate)) throw new BridgePathError()
  const canonicalCandidate = await canonicalExisting(candidate)
  if (!isCanonicalWithin(canonicalRoot, canonicalCandidate)) {
    throw new BridgePathError()
  }
  try {
    const info = await stat(canonicalCandidate)
    if (mode === 'directory' ? !info.isDirectory() : !info.isFile()) throw new BridgePathError()
  } catch (error) {
    /* v8 ignore start -- canonicalExisting already proved this path; only a concurrent filesystem change can reach the foreign error. */
    if (error instanceof BridgePathError) throw error
    throw new BridgePathError({ cause: error })
    /* v8 ignore stop */
  }
  return canonicalCandidate
}

/**
 * Resolve a path that may not exist yet and require its nearest existing ancestor to remain inside a root.
 * @param root - existing configured containment root.
 * @param candidate - absolute target path that may be created later.
 * @returns a canonical path formed from the resolved existing ancestor and normalized remaining segments.
 */
export async function containedWritablePath(root: string, candidate: string): Promise<string> {
  const canonicalRoot = await canonicalExisting(root)
  if (!win32.isAbsolute(candidate)) throw new BridgePathError()
  const suffix: string[] = []
  let current = win32.resolve(candidate)
  while (true) {
    try {
      const canonicalAncestor = await realpath(current)
      if (suffix.length > 0 && !(await stat(canonicalAncestor)).isDirectory()) throw new BridgePathError()
      const target = win32.join(canonicalAncestor, ...suffix.reverse())
      if (!isCanonicalWithin(canonicalRoot, target)) throw new BridgePathError()
      return target
    } catch (error) {
      if (error instanceof BridgePathError) throw error
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT' && code !== 'ENOTDIR') throw new BridgePathError({ cause: error })
      const parent = win32.dirname(current)
      if (parent === current) throw new BridgePathError({ cause: error })
      suffix.push(win32.basename(current))
      current = parent
    }
  }
}
