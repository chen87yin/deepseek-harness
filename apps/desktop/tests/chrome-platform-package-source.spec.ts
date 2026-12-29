import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CHROME_PLATFORM_SOURCE_DIR_SETTING,
  resolveChromePlatformSourceDirectory,
  verifyChromePlatformSourceDirectory,
} from '../scripts/chrome-platform-package-source.ts'
import { CHROME_PLATFORM_WINDOWS_PACKAGE } from '../src/chrome-platform-package-manifest.ts'

describe('Windows Chrome Platform package source', () => {
  it.each([undefined, '', '   '])('requires the configured checkout for %j', (value) => {
    expect(() => resolveChromePlatformSourceDirectory(
      value === undefined ? {} : { [CHROME_PLATFORM_SOURCE_DIR_SETTING]: value },
    )).toThrow('DSH_CHROME_PLATFORM_SOURCE_DIR is required for win-x64 packages')
  })

  it('requires the generated extension install kit before preparation starts', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dsh-chrome-platform-source-'))
    try {
      expect(() => verifyChromePlatformSourceDirectory({
        [CHROME_PLATFORM_SOURCE_DIR_SETTING]: directory,
      })).toThrow(`missing apps/chrome-extension/install-kit/${CHROME_PLATFORM_WINDOWS_PACKAGE.installKit.manifest}`)
      const installKit = join(directory, 'apps', 'chrome-extension', 'install-kit')
      await mkdir(installKit, { recursive: true })
      await writeFile(join(installKit, CHROME_PLATFORM_WINDOWS_PACKAGE.installKit.manifest), '{}\n')
      expect(verifyChromePlatformSourceDirectory({
        [CHROME_PLATFORM_SOURCE_DIR_SETTING]: directory,
      })).toBe(directory)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
