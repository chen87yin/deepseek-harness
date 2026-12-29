import { generateKeyPairSync } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CHROME_PLATFORM_EXTENSION_FILES,
  deriveChromeExtensionId,
  readChromePlatformInstallKit,
  verifyChromePlatformInstallKit,
} from '../src/chrome-platform-install-kit.ts'
import { CHROME_PLATFORM_WINDOWS_PACKAGE } from '../src/chrome-platform-package-manifest.ts'
import { prepareChromePlatformInstallKit } from '../scripts/prepare-chrome-platform.ts'

async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content, 'utf8')
}

async function sourceFixture(root: string, mutateId = ''): Promise<string> {
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const exported = pair.publicKey.export({ type: 'spki', format: 'der' })
  if (!Buffer.isBuffer(exported)) throw new Error('fixture public key did not export DER')
  const key = exported.toString('base64')
  const extensionId = mutateId || deriveChromeExtensionId(exported)
  const installKit = join(root, 'apps', 'chrome-extension', 'install-kit')
  await write(join(installKit, 'extension-install.json'), `${JSON.stringify({
    schemaVersion: 1,
    channel: 'test',
    extensionId,
    version: '1.2.3',
    unpackedDirectory: 'extension',
    nativeHostName: 'com.deepseek_harness.chrome_platform_bridge',
  }, undefined, 2)}\n`)
  await write(join(installKit, 'extension', 'manifest.json'), `${JSON.stringify({
    manifest_version: 3,
    name: 'Fixture extension',
    version: '1.2.3',
    key,
  }, undefined, 2)}\n`)
  for (const file of CHROME_PLATFORM_EXTENSION_FILES) {
    if (file !== 'manifest.json') await write(join(installKit, 'extension', file), `// ${file}\n`)
  }
  await write(join(root, 'apps', 'native-host', 'dist', 'native-host.exe'), 'MZfixture')
  await write(join(root, 'deployment', 'installer', 'windows', 'register-native-host.ps1'), '# register\n')
  await write(join(root, 'deployment', 'installer', 'windows', 'unregister-native-host.ps1'), '# unregister\n')
  await write(join(root, 'skills', 'dsh-chrome-platform-install', 'SKILL.md'), [
    '---',
    'name: dsh-chrome-platform-install',
    'description: Fixture install skill',
    '---',
    '',
    '# Install',
    '',
    'Use the packaged resources.',
    '',
  ].join('\n'))
  return extensionId
}

describe('Desktop Chrome Platform install kit', () => {
  it('keeps the Windows package list complete', () => {
    expect(CHROME_PLATFORM_WINDOWS_PACKAGE).toEqual({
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
      bridgeConfigPath: ['DeepSeek Harness', 'chrome-platform-bridge.json'],
      smokeTools: [
        'chrome_platform_connection_status',
        'bailing_order_query',
        'sycm_live_overview',
        'wxt_realtime_report',
      ],
    })
  })

  it('attaches the listed resource directory to every Windows package', async () => {
    const { createElectronBuilderConfig } = await import('../scripts/electron-builder-config.mjs')
    const config = createElectronBuilderConfig({
      DSH_DESKTOP_APP_ID: 'com.example.chrome-platform',
      DSH_DESKTOP_UNSIGNED: '1',
      DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN: 'https://policy.example.com',
      DSH_DESKTOP_MANDATORY_UPDATE_CONFIG: JSON.stringify({ allowedAuthOrigins: ['https://login.example.com'] }),
    }, 'win32', 'x64')
    expect(config.extraResources).toContainEqual(expect.objectContaining({
      to: CHROME_PLATFORM_WINDOWS_PACKAGE.resourcesDirectory,
    }))
  })

  it('stages the validated extension, Native Host, scripts, and skill with relocatable resource paths', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dsh-chrome-platform-kit-'))
    try {
      const source = join(directory, 'source')
      const output = join(directory, 'output')
      const extensionId = await sourceFixture(source)
      const prepared = await prepareChromePlatformInstallKit(source, output)
      expect(prepared).toMatchObject({ extensionId, version: '1.2.3', directory: output })
      await expect(verifyChromePlatformInstallKit(output)).resolves.toMatchObject({ extensionId, version: '1.2.3' })
      const skill = await readFile(join(output, 'skills', 'dsh-chrome-platform-install', 'SKILL.md'), 'utf8')
      expect(skill).toContain('## Harness 随包资源路径')
      expect(skill).toContain('`../../extension-install.json`')
      expect(skill).toContain('`../../native-host.exe`')
      expect(skill).not.toContain('deployment/installer/windows/register-native-host.ps1')
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('rejects a fixed Extension ID that does not match the packaged public key', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dsh-chrome-platform-kit-'))
    try {
      const source = join(directory, 'source')
      await sourceFixture(source, 'a'.repeat(32))
      await expect(readChromePlatformInstallKit(join(source, 'apps', 'chrome-extension', 'install-kit')))
        .rejects.toThrow('Extension ID does not match')
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('verifies the complete Chrome Platform runtime package closure', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dsh-chrome-platform-packages-'))
    const packages = join(directory, 'packages')
    await mkdir(packages, { recursive: true })
    const expected = [
      'chrome-platform-bailing',
      'chrome-platform-bridge',
      'chrome-platform-bundle',
      'chrome-platform-contracts',
      'chrome-platform-sycm',
      'chrome-platform-wxt',
    ]
    try {
      for (const name of expected) {
        const source = join(directory, `${name}.source`)
        const packageRoot = join(source, 'package')
        const dependencies = name === 'chrome-platform-bundle'
          ? { 'chrome-platform-bridge': '0.0.0', 'chrome-platform-sycm': '0.0.0' }
          : undefined
        await write(join(packageRoot, 'package.json'), `${JSON.stringify({
          name,
          version: '0.0.0',
          type: 'module',
          main: './lib/index.js',
          ...(dependencies === undefined ? {} : { dependencies }),
          ...(name === 'chrome-platform-bundle' ? { dsh: { bundle: { patch: './cordis.patch.yml' } } } : {}),
        })}\n`)
        await write(join(packageRoot, 'lib', 'index.js'), 'export function apply() {}\n')
        if (name === 'chrome-platform-bundle') {
          await write(join(packageRoot, 'cordis.patch.yml'), [
            '- insert:',
            '    - { name: chrome-platform-bridge }',
            '    - { name: chrome-platform-sycm }',
            '    - { name: chrome-platform-wxt }',
            '    - { name: chrome-platform-bailing }',
            '',
          ].join('\n'))
        }
        execFileSync('tar', ['-czf', join(packages, `${name}-0.0.0.tgz`), '-C', source, 'package'])
      }

      const module = await import('../src/chrome-platform-install-kit.ts')
      const verify = Reflect.get(module, 'verifyChromePlatformRuntimePackages') as
        | ((packagesDirectory: string) => Promise<readonly { readonly name: string }[]>)
        | undefined
      expect(verify).toBeTypeOf('function')
      if (verify === undefined) return
      const verified = await verify(packages)
      expect(verified.map(({ name }) => name)).toEqual(expected)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
