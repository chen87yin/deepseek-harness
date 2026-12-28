import { generateKeyPairSync } from 'node:crypto'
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
})
