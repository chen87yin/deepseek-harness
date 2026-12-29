/** Version-controlled Windows package manifest for the Chrome Platform integration. */

/** Fixed artifacts and runtime checks required in every Windows Desktop package. */
export const CHROME_PLATFORM_WINDOWS_PACKAGE = {
  schemaVersion: 1,
  target: 'win-x64',
  resourcesDirectory: 'chrome-platform',
  runtimeRoot: 'chrome-platform-bundle',
  runtimePackages: [
    'chrome-platform-bailing',
    'chrome-platform-bridge',
    'chrome-platform-bundle',
    'chrome-platform-contracts',
    'chrome-platform-sycm',
    'chrome-platform-wxt',
  ],
  extension: {
    directory: 'extension',
    files: [
      'background.js',
      'bailing/page.js',
      'manifest.json',
      'monitor/page.js',
      'sycm/page.js',
      'wxt/page.js',
    ],
  },
  installKit: {
    manifest: 'extension-install.json',
    nativeHost: 'native-host.exe',
    registrationScript: 'register-native-host.ps1',
    unregistrationScript: 'unregister-native-host.ps1',
    skillsDirectory: 'skills',
    skillFile: 'skills/dsh-chrome-platform-install/SKILL.md',
  },
  nativeHostName: 'com.deepseek_harness.chrome_platform_bridge',
  bridgeConfigPath: [
    'DeepSeek Harness',
    'chrome-platform-bridge.json',
  ],
  smokeTools: [
    'chrome_platform_connection_status',
    'bailing_order_query',
    'sycm_live_overview',
    'wxt_realtime_report',
  ],
} as const
