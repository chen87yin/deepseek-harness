/** Host-only discovery of an installed Google Chrome executable and its version. */

import { delimiter, join } from 'node:path'
import { stat as statFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const VERSION_TIMEOUT_MS = 5_000
const VERSION_PATTERN = /^Google Chrome\s+(\d+(?:\.\d+){1,3})/u

/** One installed Google Chrome executable result. */
export type ChromeDetectionResult =
  | { readonly installed: false }
  | { readonly installed: true; readonly version: string }

/** A completed version probe. */
export interface ChromeVersionResult {
  /** Combined standard output and error output. */
  readonly stdout: string
  /** Process exit code. */
  readonly code: number
}

/** Injectable discovery primitives; platform tests never launch Chrome. */
export interface ChromeDiscoveryInternals {
  /** Host platform reported by Node. */
  readonly platform: NodeJS.Platform
  /** Search path used for PATH-resolved candidates. */
  path(): string
  /** Platform install-location candidates, resolved outside the function. */
  baseCandidates(platform: NodeJS.Platform): readonly string[]
  /** Resolve one candidate; undefined means the executable is absent. */
  stat(candidate: string): Promise<{ isFile(): boolean } | undefined>
  /** Run one candidate with `--version`; implementations capture failures as non-zero codes. */
  runVersion(candidate: string): Promise<ChromeVersionResult>
}

/**
 * Resolve the current process's real discovery internals.
 * @returns filesystem and process execution backed by the current platform.
 */
export function defaultChromeDiscoveryInternals(): ChromeDiscoveryInternals {
  return {
    platform: process.platform,
    path: () => process.env.PATH ?? '',
    baseCandidates: knownCandidates,
    stat: async (candidate) => {
      try {
        return await statFile(candidate)
      } catch {
        return undefined
      }
    },
    runVersion: async (candidate) => {
      try {
        const result = await execFileAsync(candidate, ['--version'], {
          timeout: VERSION_TIMEOUT_MS,
          windowsHide: true,
          encoding: 'utf8',
          maxBuffer: 1024 * 1024,
        })
        return { stdout: result.stdout, code: 0 }
      } catch (error) {
        const output = typeof error === 'object' && error !== null && 'stdout' in error
          ? String(error.stdout)
          : ''
        return { stdout: output, code: 1 }
      }
    },
  }
}

/**
 * Detect whether Google Chrome is installed and report its version.
 * @param internals - injectable platform and process primitives.
 * @returns installed state and version, or installed false.
 */
export async function detectGoogleChrome(internals: ChromeDiscoveryInternals): Promise<ChromeDetectionResult> {
  for (const candidate of chromeCandidates(internals)) {
    const entry = await internals.stat(candidate)
    if (entry === undefined || !entry.isFile()) continue
    const result = await internals.runVersion(candidate)
    const match = result.code === 0 ? VERSION_PATTERN.exec(result.stdout.trim()) : null
    if (match?.[1] !== undefined) return { installed: true, version: match[1] }
  }
  return { installed: false }
}

function chromeCandidates(internals: ChromeDiscoveryInternals): readonly string[] {
  const pathCandidates = internals.path().length === 0
    ? []
    : internals.path().split(delimiter).flatMap(directory => pathExecutables(internals.platform).map(name => join(directory, name)))
  return [...new Set([...internals.baseCandidates(internals.platform), ...pathCandidates])]
}

function pathExecutables(platform: NodeJS.Platform): readonly string[] {
  if (platform === 'win32') return ['chrome.exe']
  if (platform === 'darwin') return ['Google Chrome']
  return ['google-chrome', 'google-chrome-stable', 'chrome']
}

function knownCandidates(platform: NodeJS.Platform): readonly string[] {
  if (platform === 'darwin') {
    const home = process.env.HOME
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      ...home === undefined || home.trim().length === 0
        ? []
        : [join(home, 'Applications', 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome')],
    ]
  }
  if (platform === 'linux') {
    return [
      '/opt/google/chrome/google-chrome',
      '/opt/google/chrome/chrome',
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
    ]
  }
  const programFiles = process.env.ProgramFiles
  const programFilesX86 = process.env['ProgramFiles(x86)']
  const localAppData = process.env.LOCALAPPDATA
  return [
    ...programFiles === undefined ? [] : [join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe')],
    ...programFilesX86 === undefined ? [] : [join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe')],
    ...localAppData === undefined ? [] : [join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe')],
  ]
}
