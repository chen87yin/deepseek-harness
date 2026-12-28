/** Validation for the unpacked Chrome Platform extension install kit carried by Windows Desktop. */

import { createHash } from 'node:crypto'
import { lstat, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

/** Fixed files built into the unpacked extension release. */
export const CHROME_PLATFORM_EXTENSION_FILES = [
  'background.js',
  'bailing/page.js',
  'manifest.json',
  'monitor/page.js',
  'sycm/page.js',
  'wxt/page.js',
] as const

const NATIVE_HOST_NAME = 'com.deepseek_harness.chrome_platform_bridge'
const INSTALL_MANIFEST_FIELDS = [
  'channel',
  'extensionId',
  'nativeHostName',
  'schemaVersion',
  'unpackedDirectory',
  'version',
] as const

/** Validated metadata from `extension-install.json`. */
export interface ChromePlatformInstallManifest {
  readonly schemaVersion: 1
  readonly channel: 'test' | 'production'
  readonly extensionId: string
  readonly version: string
  readonly unpackedDirectory: 'extension'
  readonly nativeHostName: typeof NATIVE_HOST_NAME
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validateVersion(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,4})(\.(0|[1-9][0-9]{0,4})){0,3}$/u.test(value)
    || /^0(\.0){0,3}$/u.test(value)
    || value.split('.').some(component => Number(component) > 65_535)) {
    throw new Error('chrome platform install kit: version must be a nonzero Chrome extension version')
  }
}

function validatePublicKey(value: unknown): Buffer {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('chrome platform install kit: extension manifest public key is missing')
  }
  const publicKey = Buffer.from(value, 'base64')
  if (publicKey.length === 0 || publicKey.toString('base64') !== value) {
    throw new Error('chrome platform install kit: extension manifest public key is invalid')
  }
  return publicKey
}

/**
 * Derive a Chrome extension ID from the manifest's DER public key.
 * @param publicKey - Decoded manifest public key.
 * @returns 32-character Chrome extension ID.
 */
export function deriveChromeExtensionId(publicKey: Buffer): string {
  const digest = createHash('sha256').update(publicKey).digest()
  let id = ''
  for (let index = 0; index < 16; index++) {
    const byte = digest[index] as number
    id += String.fromCharCode(97 + ((byte >> 4) & 0x0f))
    id += String.fromCharCode(97 + (byte & 0x0f))
  }
  return id
}

async function listRegularFiles(root: string, directory = root, prefix = ''): Promise<string[]> {
  const files: string[] = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    const info = await lstat(path)
    if (info.isSymbolicLink()) throw new Error(`chrome platform install kit: symbolic link ${relative} is not allowed`)
    if (info.isDirectory()) files.push(...await listRegularFiles(root, path, relative))
    else if (info.isFile()) files.push(relative)
    else throw new Error(`chrome platform install kit: unsupported entry ${relative}`)
  }
  return files.sort()
}

async function readJsonObject(path: string): Promise<Record<string, unknown>> {
  let value: unknown
  try {
    value = JSON.parse(await readFile(path, 'utf8'))
  } catch {
    throw new Error(`chrome platform install kit: invalid JSON at ${path}`)
  }
  if (!isRecord(value)) throw new Error(`chrome platform install kit: ${path} must contain a JSON object`)
  return value
}

async function validateExtensionDirectory(directory: string, manifest: ChromePlatformInstallManifest): Promise<void> {
  const actualFiles = await listRegularFiles(directory)
  if (actualFiles.length !== CHROME_PLATFORM_EXTENSION_FILES.length
    || actualFiles.some((file, index) => file !== CHROME_PLATFORM_EXTENSION_FILES[index])) {
    throw new Error('chrome platform install kit: unpacked extension files do not match the fixed release set')
  }
  const extensionManifest = await readJsonObject(join(directory, 'manifest.json'))
  if (extensionManifest.version !== manifest.version) {
    throw new Error('chrome platform install kit: extension and install manifest versions differ')
  }
  const extensionId = deriveChromeExtensionId(validatePublicKey(extensionManifest.key))
  if (extensionId !== manifest.extensionId) {
    throw new Error('chrome platform install kit: public key-derived Extension ID does not match')
  }
}

/**
 * Read and validate the build input written by `dsh-chrome-platform`'s install-kit package script.
 * @param directory - Directory holding `extension-install.json` and `extension/`.
 * @returns the validated install manifest.
 */
export async function readChromePlatformInstallKit(directory: string): Promise<ChromePlatformInstallManifest> {
  const value = await readJsonObject(join(directory, 'extension-install.json'))
  const fields = Object.keys(value).sort()
  if (fields.length !== INSTALL_MANIFEST_FIELDS.length
    || fields.some((field, index) => field !== INSTALL_MANIFEST_FIELDS[index])) {
    throw new Error('chrome platform install kit: install manifest has missing or unexpected fields')
  }
  if (value.schemaVersion !== 1) throw new Error('chrome platform install kit: schema version is unsupported')
  if (value.channel !== 'test' && value.channel !== 'production') {
    throw new Error('chrome platform install kit: channel must be test or production')
  }
  if (typeof value.extensionId !== 'string' || !/^[a-p]{32}$/u.test(value.extensionId)) {
    throw new Error('chrome platform install kit: Extension ID is invalid')
  }
  validateVersion(value.version)
  if (value.unpackedDirectory !== 'extension' || value.nativeHostName !== NATIVE_HOST_NAME) {
    throw new Error('chrome platform install kit: fixed manifest fields are invalid')
  }
  const manifest: ChromePlatformInstallManifest = {
    schemaVersion: 1,
    channel: value.channel,
    extensionId: value.extensionId,
    version: value.version,
    unpackedDirectory: 'extension',
    nativeHostName: NATIVE_HOST_NAME,
  }
  await validateExtensionDirectory(join(directory, 'extension'), manifest)
  return manifest
}

async function assertRegularNonemptyFile(path: string): Promise<void> {
  const info = await lstat(path)
  if (!info.isFile() || info.isSymbolicLink() || info.size === 0) {
    throw new Error(`chrome platform install kit: ${path} must be a nonempty regular file`)
  }
}

/**
 * Verify a staged install kit that is about to be placed in Desktop resources.
 * @param directory - Staged `chrome-platform` resource directory.
 * @returns validated install manifest.
 */
export async function verifyChromePlatformInstallKit(directory: string): Promise<ChromePlatformInstallManifest> {
  const manifest = await readChromePlatformInstallKit(directory)
  await assertRegularNonemptyFile(join(directory, 'native-host.exe'))
  await assertRegularNonemptyFile(join(directory, 'register-native-host.ps1'))
  await assertRegularNonemptyFile(join(directory, 'unregister-native-host.ps1'))
  const skillPath = join(directory, 'skills', 'dsh-chrome-platform-install', 'SKILL.md')
  await assertRegularNonemptyFile(skillPath)
  const skill = await readFile(skillPath, 'utf8')
  if (!skill.includes('name: dsh-chrome-platform-install') || !skill.includes('## Harness 随包资源路径')) {
    throw new Error('chrome platform install kit: staged installation skill is invalid')
  }
  return manifest
}
