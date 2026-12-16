import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, win32 } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ChromeManager,
  profileDirectoryFor,
  type ChromeBackend,
  type ChromeFileSystem,
  type ChromeProcess,
  type ChromeStartOptions,
} from '../src/chrome.ts'

const roots: string[] = []

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-bridge-chrome-'))
  roots.push(root)
  return root
}

class FakeChromeBackend implements ChromeBackend {
  processes: ChromeProcess[]
  readonly starts: ChromeStartOptions[] = []
  readonly terminated: number[][] = []
  failTerminate = false

  constructor(processes: ChromeProcess[] = []) {
    this.processes = processes
  }

  async list(): Promise<ChromeProcess[]> {
    return this.processes.map(process => ({ ...process }))
  }

  async terminate(pids: readonly number[]): Promise<void> {
    this.terminated.push([...pids])
    if (this.failTerminate) return
    this.processes = this.processes.filter(process => !pids.includes(process.pid))
  }

  async waitForPidsToExit(pids: readonly number[]): Promise<void> {
    if (this.processes.some(process => pids.includes(process.pid))) {
      throw new Error('processes still running')
    }
  }

  async start(options: ChromeStartOptions): Promise<{ process: ChromeProcess; cdpEndpoint: string }> {
    this.starts.push(options)
    const pid = 100 + this.starts.length
    const process = {
      pid,
      executablePath: options.executablePath,
      commandLine: `${options.executablePath} --user-data-dir="${options.profileDirectory}"`,
    }
    this.processes.push(process)
    return { process, cdpEndpoint: `ws://127.0.0.1:${pid}/devtools/browser/test` }
  }
}

function manager(
  root: string,
  backend: FakeChromeBackend,
  overrides: {
    fileSystem?: Partial<ChromeFileSystem>
    requestCdpClose?: (endpoint: string, timeoutMs: number) => Promise<void>
  } = {},
) {
  return new ChromeManager({
    config: {
      chromeExecutablePath: 'C:\\Chrome\\chrome.exe',
      chromeStartupTimeoutMs: 30_000,
      chromeExitTimeoutMs: 15_000,
      profileRoot: join(root, 'profiles'),
    },
    backend,
    requestCdpClose: overrides.requestCdpClose ?? (async () => {}),
    ...overrides.fileSystem === undefined ? {} : { fileSystem: overrides.fileSystem },
  })
}

async function template(root: string): Promise<string> {
  const directory = join(root, 'template')
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, 'Preferences'), '{"extension":"installed"}')
  return directory
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('ChromeManager', () => {
  it('ends every local Chrome process for login startup', async () => {
    const root = await tempRoot()
    const backend = new FakeChromeBackend([
      { pid: 1, executablePath: 'C:\\Chrome\\chrome.exe', commandLine: 'chrome.exe --user-data-dir=C:\\Users\\user\\profile' },
      { pid: 2, executablePath: 'C:\\Chrome\\chrome.exe', commandLine: 'chrome.exe --user-data-dir=C:\\bridge\\old\\profile' },
    ])
    const chrome = manager(root, backend)

    await chrome.endAllChrome()

    expect(backend.processes).toEqual([])
  })

  it('maps an unclosed process to CHROME_CLOSE_FAILED', async () => {
    const root = await tempRoot()
    const backend = new FakeChromeBackend([
      { pid: 1, executablePath: 'C:\\Chrome\\chrome.exe', commandLine: 'chrome.exe' },
    ])
    backend.failTerminate = true
    const chrome = manager(root, backend)

    await expect(chrome.endAllChrome()).rejects.toMatchObject({ code: 'CHROME_CLOSE_FAILED' })
  })

  it('removes only bridge-owned orphan processes and profiles', async () => {
    const root = await tempRoot()
    const profileRoot = join(root, 'profiles')
    const activeId = 'active-session'
    const activeDirectory = dirname(profileDirectoryFor(profileRoot, activeId))
    const staleDirectory = dirname(profileDirectoryFor(profileRoot, 'stale-session'))
    await mkdir(activeDirectory, { recursive: true })
    await mkdir(join(staleDirectory, 'profile'), { recursive: true })
    const user = {
      pid: 10,
      executablePath: 'C:\\Chrome\\chrome.exe',
      commandLine: 'chrome.exe --user-data-dir="C:\\Users\\user\\Chrome"',
    }
    const orphan = {
      pid: 11,
      executablePath: 'C:\\Chrome\\chrome.exe',
      commandLine: `chrome.exe --user-data-dir="${join(staleDirectory, 'profile')}"`,
    }
    const backend = new FakeChromeBackend([user, orphan])
    const chrome = manager(root, backend)

    await chrome.cleanupResiduals(activeId)

    expect(backend.processes).toEqual([user])
    await expect(stat(activeDirectory)).resolves.toBeDefined()
    await expect(stat(staleDirectory)).rejects.toThrow()
  })

  it('derives a fixed digest profile directory from opaque ids', async () => {
    const root = await tempRoot()
    const profile = profileDirectoryFor(root, '..\\escaped/session\u0000id')
    const relative = win32.relative(win32.resolve(root), win32.resolve(profile))

    expect(relative.startsWith('..')).toBe(false)
    expect(basename(profile)).toBe('profile')
    expect(basename(dirname(profile))).toMatch(/^[a-f0-9]{64}$/u)
  })

  it('copies the template and launches one visible Chrome with a private profile', async () => {
    const root = await tempRoot()
    const source = await template(root)
    const backend = new FakeChromeBackend()
    const chrome = manager(root, backend)

    const owned = await chrome.createSession(source, 'session-1')

    expect(backend.starts).toHaveLength(1)
    expect(backend.starts[0]).toMatchObject({
      executablePath: 'C:\\Chrome\\chrome.exe',
      visible: true,
      startupTimeoutMs: 30_000,
    })
    expect(basename(owned.profileDirectory)).toBe('profile')
    expect(await readFile(join(owned.profileDirectory, 'Preferences'), 'utf8')).toContain('installed')
    expect(await readFile(join(source, 'Preferences'), 'utf8')).toContain('installed')
    expect(owned.cdpEndpoint).toContain('/devtools/browser/')
  })

  it('falls back to terminating an owned process tree and still removes its profile', async () => {
    const root = await tempRoot()
    const source = await template(root)
    const backend = new FakeChromeBackend()
    const chrome = manager(root, backend)
    const owned = await chrome.createSession(source, 'session-1')

    await chrome.closeSession(owned)

    expect(backend.processes).toEqual([])
    await expect(readFile(join(owned.profileDirectory, 'Preferences'), 'utf8')).rejects.toThrow()
  })

  it('removes the profile even when Chrome exited before close was requested', async () => {
    const root = await tempRoot()
    const source = await template(root)
    const backend = new FakeChromeBackend()
    const chrome = manager(root, backend)
    const owned = await chrome.createSession(source, 'session-1')
    backend.processes = []

    await expect(chrome.closeSession(owned, async () => {
      throw new Error('browser already exited')
    })).resolves.toBeUndefined()

    await expect(readFile(join(owned.profileDirectory, 'Preferences'), 'utf8')).rejects.toThrow()
  })

  it('reports profile cleanup failure instead of complete success', async () => {
    const root = await tempRoot()
    const source = await template(root)
    const backend = new FakeChromeBackend()
    const chrome = manager(root, backend, {
      fileSystem: {
        remove: async () => {
          throw new Error('locked profile')
        },
      },
    })
    const owned = await chrome.createSession(source, 'session-1')

    await expect(chrome.closeSession(owned)).rejects.toMatchObject({ code: 'PROFILE_CLEANUP_FAILED' })
    expect(backend.processes).toEqual([])
  })
})
