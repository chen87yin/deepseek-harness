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
  const relative = win32.relative(
    win32.resolve(canonicalRoot).toLowerCase(),
    win32.resolve(canonicalCandidate).toLowerCase(),
  )
  if (relative === '..' || relative.startsWith(`..${win32.sep}`) || win32.isAbsolute(relative)) {
    throw new BridgePathError()
  }
  try {
    const info = await stat(canonicalCandidate)
    if (mode === 'directory' ? !info.isDirectory() : !info.isFile()) throw new BridgePathError()
  } catch (error) {
    if (error instanceof BridgePathError) throw error
    throw new BridgePathError({ cause: error })
  }
  return canonicalCandidate
}
