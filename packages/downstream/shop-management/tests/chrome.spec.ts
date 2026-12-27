import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import {
  defaultChromeDiscoveryInternals,
  detectGoogleChrome,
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
  readonly versionOutput: string
  readonly versionExitCode: number
}

function fakeChrome(overrides: Partial<FakeChromeInternals> = {}): {
  readonly internals: ChromeDiscoveryInternals
  readonly stat: ReturnType<typeof vi.fn>
  readonly runVersion: ReturnType<typeof vi.fn>
} {
  const options: FakeChromeInternals = {
    platform: 'win32',
    candidatePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    searchPath: '',
    baseCandidates: [],
    expectedCandidates: [],
    candidateExists: true,
    versionOutput: 'Google Chrome 139.0.7258.67',
    versionExitCode: 0,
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
  const runVersion = vi.fn(async () => ({
    stdout: options.versionOutput,
    code: options.versionExitCode,
  }))
  return {
    stat,
    runVersion,
    internals: {
      platform: options.platform,
      path: () => options.searchPath,
      baseCandidates: () => options.baseCandidates.length > 0
        ? options.baseCandidates
        : options.expectedCandidates.length > 0 ? [] : [options.candidatePath],
      stat,
      runVersion,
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

  it('does not treat Chromium or malformed version output as Google Chrome', async () => {
    const { internals } = fakeChrome({
      candidatePath: '/usr/bin/chromium',
      versionOutput: 'Chromium 138.0.7204.0',
    })
    await expect(detectGoogleChrome(internals)).resolves.toEqual({ installed: false })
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
    ctx.provide('credentials', {
      readRecord: vi.fn(),
      modifyRecord: vi.fn(),
      deleteRecord: vi.fn(),
    })
    const service = new ShopManagementService(
      ctx,
      { storeFile: 'C:\\tmp\\shops.json', loginSkillName: 'platform-login' },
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
