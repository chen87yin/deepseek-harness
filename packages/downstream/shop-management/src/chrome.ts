/** Host-only discovery of an installed Google Chrome executable and its version. */

import { delimiter, join } from 'node:path'
import { basename as posixBasename, dirname as posixDirname, join as posixJoin } from 'node:path/posix'
import { readFile, stat as statFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { ChromeDetectionResult } from './types.ts'

const execFileAsync = promisify(execFile)
const VERSION_TIMEOUT_MS = 5_000
const VERSION_PATTERN = /^(?:Google Chrome\s+)?(\d+(?:\.\d+){1,3})$/u
const WINDOWS_CHROME_PATH_ENV = 'DSH_CHROME_PATH'
const WINDOWS_VERSION_SCRIPT = [
  '$version = (Get-Item -LiteralPath $env:DSH_CHROME_PATH).VersionInfo',
  '$value = $version.ProductVersion',
  'if ([string]::IsNullOrWhiteSpace($value)) { $value = $version.FileVersion }',
  '[Console]::Out.Write($value)',
].join('; ')

export type { ChromeDetectionResult }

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
  /** Read one text metadata file; undefined means it is unavailable. */
  readTextFile(path: string): Promise<string | undefined>
  /** Run a metadata helper without invoking the Chrome executable on Windows or macOS. */
  runMetadataCommand(
    command: string,
    args: readonly string[],
    environment?: Readonly<Record<string, string>>,
  ): Promise<ChromeVersionResult>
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
    readTextFile: async (path) => {
      try {
        return await readFile(path, 'utf8')
      } catch {
        return undefined
      }
    },
    runMetadataCommand: async (command, args, environment) => {
      try {
        const result = await execFileAsync(command, [...args], {
          timeout: VERSION_TIMEOUT_MS,
          windowsHide: true,
          encoding: 'utf8',
          maxBuffer: 1024 * 1024,
          env: { ...process.env, ...environment },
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
    const version = parseChromeVersion(await candidateVersion(candidate, internals))
    if (version !== undefined) return { installed: true, version }
  }
  return { installed: false }
}

async function candidateVersion(
  candidate: string,
  internals: ChromeDiscoveryInternals,
): Promise<string | undefined> {
  if (internals.platform === 'win32') {
    return await readWindowsFileVersion(candidate, internals)
  }
  if (internals.platform === 'darwin') {
    const plist = macInfoPlist(candidate)
    if (plist === undefined) return undefined
    const metadata = await internals.readTextFile(plist)
    return metadata === undefined ? undefined : plistVersion(metadata)
  }
  if (internals.platform === 'linux') {
    const result = await internals.runMetadataCommand(candidate, ['--version'])
    return result.code === 0 ? result.stdout.trim() : undefined
  }
  return undefined
}

/**
 * Read a Windows executable's version through hidden, non-interactive PowerShell metadata access.
 * @param candidate - absolute Windows executable path whose metadata is read.
 * @param internals - injectable command runner.
 * @returns the version text, or undefined when the helper fails.
 */
export async function readWindowsFileVersion(
  candidate: string,
  internals: ChromeDiscoveryInternals,
): Promise<string | undefined> {
  const result = await internals.runMetadataCommand('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    WINDOWS_VERSION_SCRIPT,
  ], { [WINDOWS_CHROME_PATH_ENV]: candidate })
  return result.code === 0 ? result.stdout.trim() : undefined
}

function parseChromeVersion(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  return VERSION_PATTERN.exec(value.trim())?.[1]
}

function macInfoPlist(candidate: string): string | undefined {
  const macos = posixDirname(candidate)
  const contents = posixDirname(macos)
  return posixBasename(macos) === 'MacOS' && posixBasename(contents) === 'Contents'
    ? posixJoin(contents, 'Info.plist')
    : undefined
}

function plistVersion(value: string): string | undefined {
  return /<key>\s*CFBundleShortVersionString\s*<\/key>\s*<string>\s*([^<]+?)\s*<\/string>/u.exec(value)?.[1]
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
