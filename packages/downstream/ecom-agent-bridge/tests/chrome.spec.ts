import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, win32 } from 'node:path'
import { EventEmitter } from 'node:events'
import type { ChildProcess } from 'node:child_process'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import {
  ChromeManager,
  WINDOWS_CHROME_IO,
  WindowsChromeBackend,
  profileDirectoryFor,
  type ChromeBackend,
  type ChromeFileSystem,
  type ChromeProcess,
  type ChromeStartOptions,
  type WindowsChromeBackendIo,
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
  throwTerminate = false
  ignoreExit = false
  failStart = false

  constructor(processes: ChromeProcess[] = []) {
    this.processes = processes
  }

  async list(): Promise<ChromeProcess[]> {
    return this.processes.map(process => ({ ...process }))
  }

  async terminate(pids: readonly number[]): Promise<void> {
    this.terminated.push([...pids])
    if (this.throwTerminate) throw new Error('terminate failed')
    if (this.failTerminate) return
    this.processes = this.processes.filter(process => !pids.includes(process.pid))
  }

  async waitForPidsToExit(pids: readonly number[]): Promise<void> {
    if (this.ignoreExit) return
    if (this.processes.some(process => pids.includes(process.pid))) {
      throw new Error('processes still running')
    }
  }

  async start(options: ChromeStartOptions): Promise<{ process: ChromeProcess; cdpEndpoint: string }> {
    if (this.failStart) throw new Error('launch failed')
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

  it('accepts an empty process table and detects a process that remains after wait', async () => {
    const root = await tempRoot()
    const empty = new FakeChromeBackend()
    await expect(manager(root, empty).endAllChrome()).resolves.toBeUndefined()

    const stuck = new FakeChromeBackend([
      { pid: 1, executablePath: 'C:\\Chrome\\chrome.exe', commandLine: 'chrome.exe' },
    ])
    stuck.failTerminate = true
    stuck.ignoreExit = true
    await expect(manager(root, stuck).endAllChrome()).rejects.toMatchObject({
      code: 'CHROME_CLOSE_FAILED',
    })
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
    const singleQuoted = {
      pid: 12,
      executablePath: 'C:\\Chrome\\chrome.exe',
      commandLine: `chrome.exe --user-data-dir '${join(profileRoot, 'unquoted', 'profile')}'`,
    }
    const unquoted = {
      pid: 13,
      executablePath: 'C:\\Chrome\\chrome.exe',
      commandLine: `chrome.exe --user-data-dir=${join(profileRoot, 'unquoted-equals', 'profile')}`,
    }
    const noProfile = {
      pid: 14,
      executablePath: 'C:\\Chrome\\chrome.exe',
      commandLine: 'chrome.exe',
    }
    const backend = new FakeChromeBackend([user, orphan, singleQuoted, unquoted, noProfile])
    const chrome = manager(root, backend)

    await chrome.cleanupResiduals(activeId)

    expect(backend.processes).toEqual([user, noProfile])
    await expect(stat(activeDirectory)).resolves.toBeDefined()
    await expect(stat(staleDirectory)).rejects.toThrow()
  })

  it('handles an empty profile root and reports residual profile cleanup failure', async () => {
    const root = await tempRoot()
    const backend = new FakeChromeBackend()
    await expect(manager(root, backend).cleanupResiduals()).resolves.toBeUndefined()

    const chrome = manager(root, backend, {
      fileSystem: {
        remove: async () => {
          throw new Error('cannot remove stale profile')
        },
      },
    })
    await mkdir(join(root, 'profiles', 'stale'), { recursive: true })
    await expect(chrome.cleanupResiduals()).rejects.toMatchObject({
      code: 'PROFILE_CLEANUP_FAILED',
    })

    const processFailure = new FakeChromeBackend([
      {
        pid: 20,
        executablePath: 'C:\\Chrome\\chrome.exe',
        commandLine: `chrome.exe --user-data-dir=${join(root, 'profiles', 'old', 'profile')}`,
      },
    ])
    processFailure.throwTerminate = true
    await expect(manager(root, processFailure).cleanupResiduals()).rejects.toMatchObject({
      code: 'CHROME_CLOSE_FAILED',
    })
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

  it('removes a stale DevTools endpoint from the copied profile without changing the template', async () => {
    const root = await tempRoot()
    const source = await template(root)
    const stale = '65038\n/devtools/browser/stale\n'
    await writeFile(join(source, 'DevToolsActivePort'), stale)
    const backend = new FakeChromeBackend()
    const chrome = manager(root, backend)

    const owned = await chrome.createSession(source, 'session-1')

    await expect(readFile(join(owned.profileDirectory, 'DevToolsActivePort'), 'utf8')).rejects.toThrow()
    await expect(readFile(join(source, 'DevToolsActivePort'), 'utf8')).resolves.toBe(stale)
  })

  it('reports launch failure, removes the copied profile, and tolerates cleanup failure', async () => {
    const root = await tempRoot()
    const source = await template(root)
    const backend = new FakeChromeBackend()
    backend.failStart = true
    const chrome = manager(root, backend)

    await expect(chrome.createSession(source, 'session-1')).rejects.toMatchObject({
      code: 'CHROME_LAUNCH_FAILED',
    })
    await expect(stat(dirname(profileDirectoryFor(join(root, 'profiles'), 'session-1'))))
      .rejects.toThrow()

    const cleanupFailure = manager(root, backend, {
      fileSystem: {
        remove: async () => {
          throw new Error('cleanup failed')
        },
      },
    })
    await expect(cleanupFailure.createSession(source, 'session-2')).rejects.toMatchObject({
      code: 'CHROME_LAUNCH_FAILED',
    })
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

  it('closes a responsive CDP browser without process-tree termination', async () => {
    const root = await tempRoot()
    const source = await template(root)
    const backend = new FakeChromeBackend()
    const chrome = manager(root, backend)
    const owned = await chrome.createSession(source, 'session-1')
    backend.processes = []

    await owned.close()

    expect(backend.terminated).toEqual([])
    await expect(stat(dirname(owned.profileDirectory))).rejects.toThrow()
  })

  it('reports CHROME_CLOSE_FAILED when both CDP close and process-tree termination fail', async () => {
    const root = await tempRoot()
    const source = await template(root)
    const backend = new FakeChromeBackend()
    const chrome = manager(root, backend)
    const owned = await chrome.createSession(source, 'session-1')
    backend.throwTerminate = true

    await expect(chrome.closeSession(owned, async () => {
      throw new Error('cdp failed')
    })).rejects.toMatchObject({ code: 'CHROME_CLOSE_FAILED' })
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

class FakeChildProcess extends EventEmitter {
  pid: number | undefined = 200
}

describe('WindowsChromeBackend', () => {
  it('provides the native exec, spawn, delay, and clock adapters', async () => {
    const output = await WINDOWS_CHROME_IO.exec(process.execPath, ['-e', 'process.stdout.write("native-ok")'])
    expect(output.stdout).toBe('native-ok')

    const child = WINDOWS_CHROME_IO.spawn(process.execPath, ['-e', 'process.exit(0)'], {
      env: process.env,
      stdio: 'ignore',
    })
    const closed = new Promise<void>((resolve) => {
      child.once('close', () => {
        resolve()
      })
    })
    await closed
    await expect(WINDOWS_CHROME_IO.delay(0)).resolves.toBeUndefined()
    expect(WINDOWS_CHROME_IO.now()).toEqual(expect.any(Number))
  })

  function backend(overrides: {
    exec?: Mock<WindowsChromeBackendIo['exec']>
    spawn?: Mock<WindowsChromeBackendIo['spawn']>
    waitForCdp?: Mock<WindowsChromeBackendIo['waitForCdp']>
  } = {}) {
    const child = new FakeChildProcess()
    const exec: Mock<WindowsChromeBackendIo['exec']> = overrides.exec ?? vi.fn(async () => ({ stdout: '' }))
    const spawn: Mock<WindowsChromeBackendIo['spawn']> = overrides.spawn ?? vi.fn(() => child as ChildProcess)
    const waitForCdp: Mock<WindowsChromeBackendIo['waitForCdp']> = overrides.waitForCdp ?? vi.fn(async (
      _profile: string,
      _timeout: number,
      hasExited: () => boolean,
    ) => {
      expect(hasExited()).toBe(false)
      return 'ws://browser'
    })
    let now = 0
    const delay = vi.fn(async (ms: number) => {
      now += ms
    })
    const value = new WindowsChromeBackend({
      exec,
      spawn,
      waitForCdp,
      delay,
      now: () => now,
    })
    return { value, child, exec, spawn, waitForCdp, delay }
  }

  it('parses empty, single, and mixed PowerShell process results', async () => {
    const outputs = [
      '',
      JSON.stringify({ ProcessId: 1, ExecutablePath: null, CommandLine: 'chrome.exe' }),
      JSON.stringify([
        { ProcessId: 2, ExecutablePath: 'C:\\Chrome\\chrome.exe' },
        { ProcessId: 'invalid' },
        null,
      ]),
    ]
    const exec = vi.fn(async () => ({ stdout: outputs.shift() ?? '' }))
    const { value } = backend({ exec })

    await expect(value.list()).resolves.toEqual([])
    await expect(value.list()).resolves.toEqual([{
      pid: 1,
      executablePath: '',
      commandLine: 'chrome.exe',
    }])
    await expect(value.list()).resolves.toEqual([{
      pid: 2,
      executablePath: 'C:\\Chrome\\chrome.exe',
      commandLine: '',
    }])
  })

  it('terminates with and without process trees while tolerating a missing PID', async () => {
    const exec = vi.fn<WindowsChromeBackendIo['exec']>()
      .mockRejectedValueOnce(new Error('already gone'))
      .mockResolvedValue({ stdout: '' })
    const { value } = backend({ exec })

    await value.terminate([1, 2], true)
    await value.terminate([3], false)

    expect(exec.mock.calls.map(call => call[1])).toEqual([
      ['/PID', '1', '/T', '/F'],
      ['/PID', '2', '/T', '/F'],
      ['/PID', '3', '/F'],
    ])
  })

  it('waits until every watched process disappears or rejects at the deadline', async () => {
    let listCalls = 0
    const disappearing = vi.fn(async () => ({
      stdout: listCalls++ === 0
        ? JSON.stringify({ ProcessId: 5 })
        : '',
    }))
    const exiting = backend({ exec: disappearing })
    await expect(exiting.value.waitForPidsToExit([5], 200)).resolves.toBeUndefined()
    expect(exiting.delay).toHaveBeenCalledWith(100)

    const stuck = backend({
      exec: vi.fn(async () => ({ stdout: JSON.stringify({ ProcessId: 5 }) })),
    })
    await expect(stuck.value.waitForPidsToExit([5], 100)).rejects.toMatchObject({
      code: 'BRIDGE_CHROME_BACKEND_ERROR',
    })
    await expect(stuck.value.waitForPidsToExit([], 100)).resolves.toBeUndefined()
  })

  it('starts visible Chrome with scrubbed environment and rejects spawn or CDP races', async () => {
    const started = backend()
    await expect(started.value.start({
      executablePath: 'C:\\Chrome\\chrome.exe',
      profileDirectory: 'C:\\profiles\\profile',
      startupTimeoutMs: 1_000,
      visible: true,
    })).resolves.toMatchObject({
      process: { pid: 200, executablePath: 'C:\\Chrome\\chrome.exe' },
      cdpEndpoint: 'ws://browser',
    })
    expect(started.spawn).toHaveBeenCalledWith(
      'C:\\Chrome\\chrome.exe',
      expect.arrayContaining(['--remote-debugging-port=0', '--user-data-dir=C:\\profiles\\profile']),
      expect.objectContaining({ windowsHide: false, stdio: 'ignore' }),
    )

    const noPidChild = new FakeChildProcess()
    noPidChild.pid = undefined
    const missingExecutable = vi.fn<WindowsChromeBackendIo['spawn']>(() => {
      queueMicrotask(() => {
        noPidChild.emit('error', new Error('missing Chrome'))
      })
      return noPidChild as ChildProcess
    })
    const noPid = backend({ spawn: missingExecutable })
    await expect(noPid.value.start({
      executablePath: 'chrome.exe',
      profileDirectory: 'profile',
      startupTimeoutMs: 1,
      visible: false,
    })).rejects.toMatchObject({ code: 'BRIDGE_CHROME_BACKEND_ERROR' })
    await new Promise(resolve => setImmediate(resolve))

    const exited = backend()
    exited.waitForCdp.mockImplementation(async () => {
      exited.child.emit('exit', 1, null)
      return 'ws://browser'
    })
    await expect(exited.value.start({
      executablePath: 'chrome.exe',
      profileDirectory: 'profile',
      startupTimeoutMs: 1,
      visible: false,
    })).rejects.toMatchObject({ code: 'BRIDGE_CHROME_BACKEND_ERROR' })

    const spawnError = backend()
    spawnError.waitForCdp.mockImplementation(async () => {
      spawnError.child.emit('error', new Error('spawn failed'))
      return 'ws://browser'
    })
    await expect(spawnError.value.start({
      executablePath: 'chrome.exe',
      profileDirectory: 'profile',
      startupTimeoutMs: 1,
      visible: false,
    })).rejects.toThrow('spawn failed')

    const cdpFailure = backend()
    cdpFailure.waitForCdp.mockRejectedValue(new Error('cdp failed'))
    await expect(cdpFailure.value.start({
      executablePath: 'chrome.exe',
      profileDirectory: 'profile',
      startupTimeoutMs: 1,
      visible: false,
    })).rejects.toThrow('cdp failed')
    expect(cdpFailure.exec).toHaveBeenCalled()
  })
})
