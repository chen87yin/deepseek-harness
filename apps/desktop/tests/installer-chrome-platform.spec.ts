/** NSIS lifecycle coverage for the optional Chrome Platform Native Host registration. */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const scripts = readFileSync(join(import.meta.dirname, '..', 'scripts', 'installer.nsh'), 'utf8')
const uninstall = readFileSync(join(import.meta.dirname, '..', 'installer', 'uninstall.nsh'), 'utf8')

it('removes the packaged Chrome Platform Native Host registration during a real uninstall', () => {
  expect(scripts).toMatch(/Call un\.CleanRegistration\r?\n\s*Call un\.CleanChromePlatformRegistration\r?\n\s*Call un\.CleanData/u)
  const start = uninstall.indexOf('Function un.CleanChromePlatformRegistration')
  const end = uninstall.indexOf('FunctionEnd', start)
  expect(start).toBeGreaterThan(-1)
  expect(end).toBeGreaterThan(start)
  const cleanup = uninstall.slice(start, end)
  expect(cleanup).toContain('${If} ${isUpdated}')
  expect(cleanup).toContain('${OrIf} $UnDirectoryOnly == 1')
  expect(cleanup).toContain('${OrIfNot} ${FileExists} "$PLUGINSDIR\\unregister-native-host.ps1"')
  expect(cleanup).toContain('powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\\unregister-native-host.ps1"')
  expect(cleanup).toContain('Pop $0')
  expect(cleanup).toContain('StrCpy $UnCleanupResult 1')

  const cleanupStart = uninstall.indexOf('Function un.BeginCleanup')
  const cleanupEnd = uninstall.indexOf('Function un.FinishCleanup', cleanupStart)
  const beginCleanup = uninstall.slice(cleanupStart, cleanupEnd)
  expect(beginCleanup).toContain('CopyFiles /SILENT "$INSTDIR\\resources\\chrome-platform\\unregister-native-host.ps1" "$PLUGINSDIR\\unregister-native-host.ps1"')
  expect(beginCleanup.indexOf('CopyFiles /SILENT')).toBeLessThan(beginCleanup.indexOf('window-frame.dll::UninstallPayload'))
})
