/** Chrome process ownership, copied profiles, CDP startup, and cleanup. */

import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, mkdir, readdir, rm } from 'node:fs/promises'
import { dirname, join, win32 } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { HarnessError } from '@deepseek-ai/dsh-error'
import { scrubbedParentEnv } from '@deepseek-ai/dsh-subprocess'
import { requestBrowserClose, waitForChromeCdp } from './cdp.ts'
import type { BridgeConfig } from './config.ts'
import { BridgeError } from './error.ts'

const execFileAsync = promisify(execFile)

/** One running Chrome process discovered on the local machine. */
export interface ChromeProcess {
  /** Operating-system process id. */
  pid: number
  /** Executable path reported for the process. */
  executablePath: string
  /** Complete command line used to distinguish bridge-owned instances. */
  commandLine: string
}

/** Inputs used to start one visible, Bridge-owned Chrome process. */
export interface ChromeStartOptions {
  /** Absolute Chrome executable path. */
  executablePath: string
  /** Fresh copied profile used only by this session. */
  profileDirectory: string
  /** Break before CDP readiness. */
  startupTimeoutMs: number
  /** Whether the launched window is visible. */
  visible: boolean
}

/** A live Chrome process owned by one bridge interaction. */
export interface OwnedChrome {
  /** Caller-provided opaque interaction id. */
  bridgeSessionId: string
  /** Copied user-data-dir used by this process. */
  profileDirectory: string
  /** Browser-level DevTools WebSocket endpoint. */
  cdpEndpoint: string
  /** Process identity retained for close and diagnostics. */
  process: ChromeProcess
  /** Close this exact browser, wait, and remove its profile. */
  close(): Promise<void>
}

/** Platform process operations injected behind the Chrome lifecycle manager. */
export interface ChromeBackend {
  /** List all local `chrome.exe` processes. */
  list(): Promise<ChromeProcess[]>
  /** Terminate the named process ids, optionally including their process trees. */
  terminate(pids: readonly number[], tree: boolean): Promise<void>
  /** Resolve only after every named process has exited. */
  waitForPidsToExit(pids: readonly number[], timeoutMs: number): Promise<void>
  /** Start one process and resolve after its CDP endpoint is ready. */
  start(options: ChromeStartOptions): Promise<{ process: ChromeProcess; cdpEndpoint: string }>
}

/** File operations used for template copies and profile ownership. */
export interface ChromeFileSystem {
  /** Create a directory, optionally including parents. */
  createDirectory(path: string, recursive: boolean): Promise<void>
  /** Copy one complete directory without replacing an existing destination. */
  copyDirectory(source: string, destination: string): Promise<void>
  /** Remove a directory tree when present. */
  remove(path: string): Promise<void>
  /** List direct entry names under a directory. */
  listEntries(path: string): Promise<string[]>
}

/** Dependencies and configured paths for {@link ChromeManager}. */
export interface ChromeManagerOptions {
  /** Validated Bridge settings relevant to Chrome and profiles. */
  config: Pick<BridgeConfig, 'chromeExecutablePath' | 'chromeStartupTimeoutMs' | 'chromeExitTimeoutMs' | 'profileRoot'>
  /** Operating-system process adapter. */
  backend: ChromeBackend
  /** Optional filesystem adapter used by focused tests or alternate hosts. */
  fileSystem?: Partial<ChromeFileSystem>
  /** Optional CDP close function; production defaults to {@link requestBrowserClose}. */
  requestCdpClose?: (endpoint: string, timeoutMs: number) => Promise<void>
}

const defaultFileSystem: ChromeFileSystem = {
  createDirectory: async (path, recursive) => {
    await mkdir(path, { recursive })
  },
  copyDirectory: async (source, destination) => {
    await cp(source, destination, { recursive: true, errorOnExist: true, force: false })
  },
  remove: async (path) => {
    await rm(path, { recursive: true, force: true })
  },
  listEntries: async path => readdir(path),
}

function profileDigest(id: string): string {
  return createHash('sha256').update(id).digest('hex')
}

/**
 * Derive the private profile for an opaque caller id without using caller text as a path.
 * @param profileRoot - Bridge-owned root for all task profiles.
 * @param id - caller-provided opaque bridge session id.
 * @returns the profile directory below a fixed digest directory.
 */
export function profileDirectoryFor(profileRoot: string, id: string): string {
  return join(profileRoot, profileDigest(id), 'profile')
}

function isWithin(root: string, candidate: string): boolean {
  const relative = win32.relative(
    win32.resolve(root).toLowerCase(),
    win32.resolve(candidate).toLowerCase(),
  )
  return relative !== '..' && !relative.startsWith(`..${win32.sep}`) && !win32.isAbsolute(relative)
}

function commandProfileDirectory(commandLine: string): string | undefined {
  const match = /(?:^|\s)--user-data-dir(?:=|\s+)(?:"([^"]+)"|'([^']+)'|([^\s]+))/iu.exec(commandLine)
  return match?.[1] ?? match?.[2] ?? match?.[3]
}

function bridgeError(code: 'CHROME_CLOSE_FAILED' | 'CHROME_LAUNCH_FAILED' | 'PROFILE_CLEANUP_FAILED', cause: unknown): BridgeError {
  return new BridgeError(code, cause === undefined ? undefined : { cause })
}

/** Owns all Chrome process and copied-profile operations for one bridge instance. */
export class ChromeManager {
  private readonly fileSystem: ChromeFileSystem
  private readonly requestCdpClose: (endpoint: string, timeoutMs: number) => Promise<void>

  /** @param options - configured paths, process backend, and optional filesystem/CDP adapters. */
  constructor(private readonly options: ChromeManagerOptions) {
    this.fileSystem = { ...defaultFileSystem, ...options.fileSystem }
    this.requestCdpClose = options.requestCdpClose ?? requestBrowserClose
  }

  /** End every local Chrome process and prove none remains. */
  async endAllChrome(): Promise<void> {
    try {
      const processes = await this.options.backend.list()
      await this.options.backend.terminate(processes.map(process => process.pid), true)
      await this.options.backend.waitForPidsToExit(
        processes.map(process => process.pid),
        this.options.config.chromeExitTimeoutMs,
      )
      const remaining = await this.options.backend.list()
      if (remaining.length > 0) throw new Error('Chrome processes remain after termination')
    } catch (error) {
      throw bridgeError('CHROME_CLOSE_FAILED', error)
    }
  }

  /**
   * Remove bridge-owned orphan Chrome processes and copied profiles, preserving one active digest if supplied.
   * @param activeId - currently active bridge session whose copied profile must remain.
   */
  async cleanupResiduals(activeId?: string): Promise<void> {
    const profileRoot = this.options.config.profileRoot
    try {
      const owned = (await this.options.backend.list()).filter((process) => {
        const directory = commandProfileDirectory(process.commandLine)
        return directory !== undefined && isWithin(profileRoot, directory)
      })
      const pids = owned.map(process => process.pid)
      await this.options.backend.terminate(pids, true)
      await this.options.backend.waitForPidsToExit(pids, this.options.config.chromeExitTimeoutMs)
    } catch (error) {
      throw bridgeError('CHROME_CLOSE_FAILED', error)
    }
    try {
      await this.fileSystem.createDirectory(profileRoot, true)
      const preserve = activeId === undefined ? undefined : profileDigest(activeId)
      for (const entry of await this.fileSystem.listEntries(profileRoot)) {
        if (entry === preserve) continue
        await this.fileSystem.remove(join(profileRoot, entry))
      }
    } catch (error) {
      throw bridgeError('PROFILE_CLEANUP_FAILED', error)
    }
  }

  /**
   * Copy a template and launch one visible Chrome with its private CDP endpoint.
   * @param templateDirectory - validated template directory owned by the caller.
   * @param bridgeSessionId - caller-provided interaction id used only through a digest.
   * @returns the live bridge-owned Chrome handle.
   */
  async createSession(templateDirectory: string, bridgeSessionId: string): Promise<OwnedChrome> {
    const profileRoot = this.options.config.profileRoot
    const profileDirectory = profileDirectoryFor(profileRoot, bridgeSessionId)
    const taskDirectory = dirname(profileDirectory)
    try {
      await this.fileSystem.createDirectory(profileRoot, true)
      await this.fileSystem.createDirectory(taskDirectory, false)
      await this.fileSystem.copyDirectory(templateDirectory, profileDirectory)
      const started = await this.options.backend.start({
        executablePath: this.options.config.chromeExecutablePath,
        profileDirectory,
        startupTimeoutMs: this.options.config.chromeStartupTimeoutMs,
        visible: true,
      })
      const owned: OwnedChrome = {
        bridgeSessionId,
        profileDirectory,
        cdpEndpoint: started.cdpEndpoint,
        process: started.process,
        close: () => this.closeSession(owned),
      }
      return owned
    } catch (error) {
      try {
        await this.fileSystem.remove(taskDirectory)
      } catch (_cleanupFailed) {
        // The failed launch is still reported; profile residue is removed by the next cleanup pass.
      }
      throw bridgeError('CHROME_LAUNCH_FAILED', error)
    }
  }

  /**
   * Close one Bridge-owned Chrome, wait for exit, and remove its copied profile.
   * @param chrome - handle returned from {@link createSession}.
   * @param requestClose - optional CDP close override used to verify fallback behavior.
   */
  async closeSession(
    chrome: OwnedChrome,
    requestClose: (endpoint: string, timeoutMs: number) => Promise<void> = this.requestCdpClose,
  ): Promise<void> {
    const pid = chrome.process.pid
    let cdpCloseRequested = false
    try {
      await requestClose(chrome.cdpEndpoint, this.options.config.chromeExitTimeoutMs)
      cdpCloseRequested = true
    } catch (_cdpCloseFailed) {
      // The process-tree termination below establishes whether the browser can still be closed.
    }
    try {
      if (cdpCloseRequested) {
        try {
          await this.options.backend.waitForPidsToExit([pid], this.options.config.chromeExitTimeoutMs)
        } catch (_stillRunning) {
          await this.options.backend.terminate([pid], true)
          await this.options.backend.waitForPidsToExit([pid], this.options.config.chromeExitTimeoutMs)
        }
      } else {
        await this.options.backend.terminate([pid], true)
        await this.options.backend.waitForPidsToExit([pid], this.options.config.chromeExitTimeoutMs)
      }
    } catch (error) {
      throw bridgeError('CHROME_CLOSE_FAILED', error)
    }
    try {
      await this.fileSystem.remove(dirname(chrome.profileDirectory))
    } catch (error) {
      throw bridgeError('PROFILE_CLEANUP_FAILED', error)
    }
  }
}

class ChromeBackendError extends HarnessError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, 'BRIDGE_CHROME_BACKEND_ERROR', options)
  }
}

function processRows(text: string): unknown {
  const trimmed = text.trim()
  return trimmed === '' ? [] : JSON.parse(trimmed)
}

interface WindowsProcessRow {
  ProcessId?: unknown
  ExecutablePath?: unknown
  CommandLine?: unknown
}

function windowsChromeProcesses(value: unknown): ChromeProcess[] {
  const rows = Array.isArray(value) ? value : [value]
  return rows.flatMap((row): ChromeProcess[] => {
    if (typeof row !== 'object' || row === null) return []
    const process = row as WindowsProcessRow
    if (typeof process.ProcessId !== 'number') return []
    return [{
      pid: process.ProcessId,
      executablePath: typeof process.ExecutablePath === 'string' ? process.ExecutablePath : '',
      commandLine: typeof process.CommandLine === 'string' ? process.CommandLine : '',
    }]
  })
}

/** Real Windows process backend for the local bridge host. */
export class WindowsChromeBackend implements ChromeBackend {
  async list(): Promise<ChromeProcess[]> {
    const command = "$p = Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Select-Object ProcessId,ExecutablePath,CommandLine; $p | ConvertTo-Json -Compress"
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
    })
    return windowsChromeProcesses(processRows(stdout))
  }

  async terminate(pids: readonly number[], tree: boolean): Promise<void> {
    for (const pid of pids) {
      try {
        await execFileAsync('taskkill.exe', [
          '/PID', String(pid),
          ...tree ? ['/T'] : [],
          '/F',
        ], { windowsHide: true })
      } catch (_terminationFailed) {
        // waitForPidsToExit re-reads the process table and decides whether the process actually survived.
      }
    }
  }

  async waitForPidsToExit(pids: readonly number[], timeoutMs: number): Promise<void> {
    if (pids.length === 0) return
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const alive = new Set((await this.list()).map(process => process.pid))
      if (pids.every(pid => !alive.has(pid))) return
      await delay(100)
    }
    throw new ChromeBackendError('Chrome processes did not exit before the deadline')
  }

  async start(options: ChromeStartOptions): Promise<{ process: ChromeProcess; cdpEndpoint: string }> {
    const args = [
      '--remote-debugging-port=0',
      `--user-data-dir=${options.profileDirectory}`,
      '--no-first-run',
      '--no-default-browser-check',
      'about:blank',
    ]
    const child = spawn(options.executablePath, args, {
      env: scrubbedParentEnv(),
      windowsHide: !options.visible,
      stdio: 'ignore',
    })
    if (child.pid === undefined) {
      throw new ChromeBackendError('Chrome could not be started')
    }
    let exited = false
    let spawnFailure: unknown
    child.once('exit', () => { exited = true })
    child.once('error', (error) => {
      exited = true
      spawnFailure = error
    })
    try {
      const cdpEndpoint = await waitForChromeCdp(options.profileDirectory, options.startupTimeoutMs, () => exited)
      if (spawnFailure !== undefined || exited) {
        throw spawnFailure ?? new ChromeBackendError('Chrome exited while its CDP endpoint was being resolved')
      }
      return {
        process: {
          pid: child.pid,
          executablePath: options.executablePath,
          commandLine: `${options.executablePath} ${args.join(' ')}`,
        },
        cdpEndpoint,
      }
    } catch (error) {
      await this.terminate([child.pid], true)
      throw error
    }
  }
}
