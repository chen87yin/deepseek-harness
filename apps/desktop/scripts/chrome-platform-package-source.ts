/** Resolve and check the local checkout required by the Windows Chrome Platform package manifest. */

import { existsSync, statSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { CHROME_PLATFORM_WINDOWS_PACKAGE } from '../src/chrome-platform-package-manifest.ts'

const APP_ROOT = resolve(import.meta.dirname, '..')

/** Environment variable naming the `dsh-chrome-platform` checkout used by Windows packaging. */
export const CHROME_PLATFORM_SOURCE_DIR_SETTING = 'DSH_CHROME_PLATFORM_SOURCE_DIR'

/**
 * Resolve the checkout directory required by the Windows package manifest.
 * @param environment - Selected packaging environment.
 * @returns Absolute path to the configured checkout.
 */
export function resolveChromePlatformSourceDirectory(environment: NodeJS.ProcessEnv): string {
  const configured = environment[CHROME_PLATFORM_SOURCE_DIR_SETTING]?.trim()
  if (configured === undefined || configured === '') {
    throw new Error(
      `desktop package: ${CHROME_PLATFORM_SOURCE_DIR_SETTING} is required for ${CHROME_PLATFORM_WINDOWS_PACKAGE.target} packages; configure it in .env.windows or the selected machine preset`,
    )
  }
  return isAbsolute(configured) ? configured : resolve(APP_ROOT, configured)
}

/**
 * Verify that the configured checkout and generated extension install kit are present before a Windows build starts.
 * @param environment - Selected packaging environment.
 * @returns Absolute path to the verified checkout.
 */
export function verifyChromePlatformSourceDirectory(environment: NodeJS.ProcessEnv): string {
  const source = resolveChromePlatformSourceDirectory(environment)
  let directory = false
  try {
    directory = statSync(source).isDirectory()
  } catch (error) {
    throw new Error(`desktop package: ${CHROME_PLATFORM_SOURCE_DIR_SETTING} must identify an existing checkout: ${source}`, { cause: error })
  }
  if (!directory) {
    throw new Error(`desktop package: ${CHROME_PLATFORM_SOURCE_DIR_SETTING} must identify an existing checkout: ${source}`)
  }
  const installKit = join(source, 'apps', 'chrome-extension', 'install-kit')
  if (!existsSync(join(installKit, CHROME_PLATFORM_WINDOWS_PACKAGE.installKit.manifest))) {
    throw new Error(
      `desktop package: ${CHROME_PLATFORM_SOURCE_DIR_SETTING} checkout is missing apps/chrome-extension/install-kit/${CHROME_PLATFORM_WINDOWS_PACKAGE.installKit.manifest}`,
    )
  }
  return source
}
