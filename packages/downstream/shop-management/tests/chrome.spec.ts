import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import {
  defaultChromeDiscoveryInternals,
  detectGoogleChrome,
  readWindowsFileVersion,
  type ChromeDiscoveryInternals,
} from '../src/chrome.ts'
import { ShopManagementService } from '../src/service.ts'

type DetectionResult = { installed: false } | { installed: true; version: string }

interface FakeChromeInternals {
  readonly platform: NodeJS.Platform
  readonly candidatePath: string
  readonly searchPath: string
  readonly baseCandidates: readonly string[]
  readonly expectedCandidates: readonly string[]
  readonly candidateExists: boolean
  readonly versionMetadata: string
  readonly metadataExitCode: number
}

function fakeChrome(overrides: Partial<FakeChromeInternals> = {}): {
  readonly internals: ChromeDiscoveryInternals
  readonly stat: ReturnType<typeof vi.fn>
  readonly readTextFile: ReturnType<typeof vi.fn>
  readonly runMetadataCommand: ReturnType<typeof vi.fn>
} {
  const platform = overrides.platform ?? 'win32'
  const options: FakeChromeInternals = {
    platform,
    candidatePath: platform === 'darwin'
      ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
      : platform === 'linux' ? '/usr/bin/google-chrome' : 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    searchPath: '',
    baseCandidates: [],
    expectedCandidates: [],
    candidateExists: true,
    versionMetadata: '139.0.7258.67',
    metadataExitCode: 0,
    ...overrides,
  }
  const resolvedBase = options.baseCandidates.length > 0
    ? options.baseCandidates
    : [options.candidatePath]
  const stat = vi.fn(async (candidate: string) => {
    const expected = options.expectedCandidates.length > 0
      ? options.expectedCandidates
      : resolvedBase
    return options.candidateExists && expected.includes(candidate) ? { isFile: () => true } : undefined
  })
  const readTextFile = vi.fn(async (path: string) => path.endsWith('/Contents/Info.plist')
    ? `<plist><dict><key>CFBundleShortVersionString</key><string>${options.versionMetadata}</string></dict></plist>`
    : options.versionMetadata)
  const runMetadataCommand = vi.fn(async (
    _command: string,
    _args: readonly string[],
    _environment?: Readonly<Record<string, string>>,
  ) => ({
    stdout: options.platform === 'linux'
      ? `Google Chrome ${options.versionMetadata}`
      : options.versionMetadata,
    code: options.metadataExitCode,
  }))
  return {
    stat,
    readTextFile,
    runMetadataCommand,
    internals: {
      platform: options.platform,
      path: () => options.searchPath,
      baseCandidates: () => options.baseCandidates.length > 0
        ? options.baseCandidates
        : options.expectedCandidates.length > 0 ? [] : [options.candidatePath],
      stat,
      readTextFile,
      runMetadataCommand,
    },
  }
}

describe('Google Chrome discovery', () => {
  it.each(['win32', 'darwin', 'linux'] as const)('reports Google Chrome and its version on %s', async (platform) => {
    const { internals } = fakeChrome({ platform })
    await expect(detectGoogleChrome(internals)).resolves.toEqual({
      installed: true,
      version: '139.0.7258.67',
    })
  })

  it('reads Windows executable metadata without executing Chrome', async () => {
    const candidate = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
    const { internals, runMetadataCommand } = fakeChrome({ platform: 'win32', candidatePath: candidate })

    await expect(detectGoogleChrome(internals)).resolves.toEqual({
      installed: true,
      version: '139.0.7258.67',
    })

    expect(runMetadataCommand).toHaveBeenCalledOnce()
    const [command, args, environment] = runMetadataCommand.mock.calls[0] as [
      string,
      readonly string[],
      Readonly<Record<string, string>> | undefined,
    ]
    expect(command).toBe('powershell.exe')
    expect(args).toEqual(expect.arrayContaining(['-NoProfile', '-NonInteractive', '-Command']))
    expect(environment).toEqual({ DSH_CHROME_PATH: candidate })
    expect(command).not.toBe(candidate)
  })

  it('reads the macOS application Info.plist without executing Chrome', async () => {
    const candidate = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    const { internals, readTextFile, runMetadataCommand } = fakeChrome({ platform: 'darwin', candidatePath: candidate })

    await expect(detectGoogleChrome(internals)).resolves.toEqual({
      installed: true,
      version: '139.0.7258.67',
    })

    expect(readTextFile).toHaveBeenCalledWith('/Applications/Google Chrome.app/Contents/Info.plist')
    expect(runMetadataCommand).not.toHaveBeenCalled()
  })

  it.runIf(process.platform === 'win32')('reads real Windows file metadata through the hidden PowerShell helper', async () => {
    const internals = defaultChromeDiscoveryInternals()
    await expect(readWindowsFileVersion(process.execPath, internals)).resolves.toMatch(/^\d+(?:\.\d+){1,3}$/u)
  })

  it('does not treat Chromium or malformed Windows metadata as Google Chrome', async () => {
    const chromium = fakeChrome({
      candidatePath: '/usr/bin/chromium',
      versionMetadata: 'Chromium 138.0.7204.0',
    })
    await expect(detectGoogleChrome(chromium.internals)).resolves.toEqual({ installed: false })

    const malformed = fakeChrome({
      platform: 'win32',
      versionMetadata: '139.0.7258.67-preview',
    })
    await expect(detectGoogleChrome(malformed.internals)).resolves.toEqual({ installed: false })
  })

  it('does not treat a malformed macOS Info.plist as Google Chrome', async () => {
    const { internals, readTextFile, runMetadataCommand } = fakeChrome({ platform: 'darwin' })
    readTextFile.mockResolvedValueOnce('<plist><dict></dict></plist>')

    await expect(detectGoogleChrome(internals)).resolves.toEqual({ installed: false })
    expect(runMetadataCommand).not.toHaveBeenCalled()
  })

  it('finds Chrome through PATH directories by joining the platform executable name', async () => {
    const { internals } = fakeChrome({
      platform: 'win32',
      candidatePath: 'C:\\tools\\unrelated.exe',
      searchPath: 'C:\\bin;D:\\tools',
      baseCandidates: [],
      expectedCandidates: ['C:\\bin\\chrome.exe'],
    })
    await expect(detectGoogleChrome(internals)).resolves.toEqual({
      installed: true,
      version: '139.0.7258.67',
    })
  })

  it('exposes Chrome discovery through getChrome with injected internals', async () => {
    const result: DetectionResult = { installed: true, version: '139.0.7258.67' }
    const detect = vi.fn(async () => result)
    const ctx = new Context()
    const service = new ShopManagementService(
      ctx,
      { loginSkillName: 'platform-login' },
      { load: async () => ({ version: 1 as const, shops: [], schedule: null }), save: vi.fn() },
      detect,
    )
    await expect(service.getChrome()).resolves.toEqual(result)
    expect(detect).toHaveBeenCalledOnce()
  })

  it('does not emit a relative personal Applications candidate when HOME is absent', () => {
    vi.stubEnv('HOME', '')
    try {
      const internals = defaultChromeDiscoveryInternals()
      const candidates = internals.baseCandidates('darwin')
      expect(candidates.some(candidate => candidate.startsWith('Applications'))).toBe(false)
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
