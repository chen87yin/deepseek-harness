/** OS credential-manager provider for references and durable records. */
import { isDeepStrictEqual } from 'node:util'
import { readFile, unlink } from 'node:fs/promises'
import type { Context } from '@deepseek-ai/cordis'
import {
  CredentialProvider,
  isCredentialRefName,
  parseCredentialKey,
  type ApiKeyRecord,
  type CredentialInfo,
  type CredentialKey,
  type CredentialRecord,
  type CredentialRecordEntry,
  type CredentialRecordInfo,
  type CredentialRef,
  type GrantRecord,
  type ResolvedCredential,
} from '@deepseek-ai/dsh-credentials'
import { AsyncEntry, Entry, findCredentialsAsync, type Credential } from '@napi-rs/keyring'
import z from '@deepseek-ai/schemastery'
import { parse as parseYaml } from 'yaml'

const REF_PREFIX = 'ref:'
const RECORD_PREFIX = 'record:'
const DEFAULT_SERVICE = 'com.shine-ai.harness.credentials'

/** Deployment settings for the OS credential manager. */
export interface Config {
  /** Service namespace shown by the platform credential manager. */
  service?: string
  /** Legacy local credential document imported once and removed after a complete migration. */
  legacyFile?: string
}

/** Runtime schema for {@link Config}. */
const Config = z.object({
  service: z.string().default(DEFAULT_SERVICE),
  legacyFile: z.string(),
})

/** One platform keyring item as consumed by the provider. */
export interface KeyringEntry {
  getPassword(): Promise<string | null>
  setPassword(password: string): Promise<void>
  deletePassword(): Promise<boolean>
}

/** Injectable keyring operations used to pin tests without touching the host account. */
export interface KeyringInternals {
  entry(service: string, account: string): KeyringEntry
  list(service: string): Promise<readonly Credential[]>
}

function nativeInternals(): KeyringInternals {
  return {
    entry: (service, account) => new AsyncEntry(service, account, { linux: { store: 'secret-service' } }),
    list: service => findCredentialsAsync(service),
  }
}

/**
 * Read and validate one stored record through the synchronous native keyring API.
 * @param key - stored record address.
 * @param service - credential-manager service namespace; defaults to the provider's service.
 * @returns the validated record, or undefined while no value is stored.
 */
export function readCredentialRecordSync(
  key: CredentialKey,
  service = DEFAULT_SERVICE,
): CredentialRecord | undefined {
  const serialized = new Entry(service, `${RECORD_PREFIX}${key}`, { linux: { store: 'secret-service' } }).getPassword()
  return serialized === null ? undefined : parseRecord(serialized)
}

function maskCredential(value: string): string {
  const chars = Array.from(value)
  const providerEnd = chars.findIndex(char => char === '-' || char === '_') + 1
  const hidden = chars.length - providerEnd - 5 - 4
  return hidden < 8 ? '…'.repeat(chars.length)
    : `${chars.slice(0, providerEnd + 5).join('')}${'…'.repeat(hidden)}${chars.slice(-4).join('')}`
}

function isStringRecord(value: unknown): value is Readonly<Record<string, string>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.values(value).every(entry => typeof entry === 'string')
}

function parseApiKeyRecord(value: Readonly<Record<string, unknown>>): ApiKeyRecord | undefined {
  if (value.kind !== 'api-key') return undefined
  if (value.key !== undefined && (typeof value.key !== 'string' || value.key.length === 0)) {
    throw /* plain-error: Malformed stored credential records surface as an opaque provider failure. */ new Error('credentials-keyring: stored API key record has an invalid key')
  }
  if (value.env !== undefined && !isStringRecord(value.env)) {
    throw /* plain-error: Malformed stored credential records surface as an opaque provider failure. */ new Error('credentials-keyring: stored API key record has invalid environment values')
  }
  return {
    kind: 'api-key',
    ...value.key === undefined ? {} : { key: value.key },
    ...value.env === undefined ? {} : { env: value.env },
  }
}

function parseGrantRecord(value: Readonly<Record<string, unknown>>): GrantRecord | undefined {
  if (value.kind !== 'grant' || !('payload' in value)) return undefined
  try {
    const serialized = JSON.stringify(value.payload)
    if (!isDeepStrictEqual(JSON.parse(serialized), value.payload)) {
      throw /* plain-error: Non-JSON grant payload violates the stored-serialization invariant. */ new Error('payload does not survive JSON round trip')
    }
  } catch (error) {
    throw /* plain-error: Corrupt stored grant records surface as an opaque provider failure. */ new Error('credentials-keyring: stored grant record has an invalid payload', { cause: error })
  }
  return { kind: 'grant', payload: value.payload }
}

function parseRecord(serialized: string): CredentialRecord {
  let value: unknown
  try {
    value = JSON.parse(serialized)
  } catch (error) {
    throw /* plain-error: Corrupt stored credentials surface as an opaque provider failure. */ new Error('credentials-keyring: stored record is not JSON', { cause: error })
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw /* plain-error: Corrupt stored credentials surface as an opaque provider failure. */ new Error('credentials-keyring: stored record must be an object')
  }
  const record = parseApiKeyRecord(value as Readonly<Record<string, unknown>>)
    ?? parseGrantRecord(value as Readonly<Record<string, unknown>>)
  if (record === undefined) throw /* plain-error: Corrupt stored credentials surface as an opaque provider failure. */ new Error('credentials-keyring: stored record has an unknown kind')
  return record
}

function serializeRecord(record: CredentialRecord): string {
  if (record.kind === 'grant') {
    const serialized = JSON.stringify(record.payload)
    if (!isDeepStrictEqual(JSON.parse(serialized), record.payload)) {
      throw /* plain-error: Non-JSON grant payload violates the stored-serialization invariant. */ new Error('credentials-keyring: grant payload does not survive a JSON round trip')
    }
  } else {
    if (record.key !== undefined && (typeof record.key !== 'string' || record.key.length === 0)) {
      throw /* plain-error: Malformed stored credential records surface as an opaque provider failure. */ new Error('credentials-keyring: API key record has an invalid key')
    }
    if (record.env !== undefined && !isStringRecord(record.env)) {
      throw /* plain-error: Malformed stored credential records surface as an opaque provider failure. */ new Error('credentials-keyring: API key record has invalid environment values')
    }
  }
  return JSON.stringify(record)
}

/** OS credential-manager provider for Host credentials. */
export class KeyringCredentialProvider extends CredentialProvider {
  static Config = Config

  private readonly service: string
  private readonly internals: KeyringInternals
  private readonly legacyMigration: Promise<void>
  private operations = Promise.resolve()
  private disposed = false

  /**
   * @param ctx - Host context that owns the credential service.
   * @param config - platform credential-manager namespace.
   * @param internals - injectable keyring adapter for tests.
   */
  constructor(ctx: Context, config: Config = {}, internals = nativeInternals()) {
    super(ctx)
    const resolved = Config(config) as Config & { service: string }
    if (resolved.service.trim().length === 0) throw /* plain-error: Empty service name is invalid configuration rejected at plugin load. */ new Error('credentials-keyring: service must not be empty')
    this.service = resolved.service
    this.internals = internals
    this.legacyMigration = resolved.legacyFile === undefined ? Promise.resolve() : this.migrateLegacy(resolved.legacyFile)
    ctx.effect(() => async () => {
      this.disposed = true
      await this.legacyMigration
      await this.operations
    }, 'credentials-keyring: lifetime')
  }

  override async resolve(ref: CredentialRef): Promise<ResolvedCredential | undefined> {
    this.assertOpen('resolve', ref)
    const stored = await (await this.readyEntry(`${REF_PREFIX}${ref}`)).getPassword()
    if (stored !== null && stored.length > 0) return { value: stored, source: 'keyring' }
    const ambient = process.env[ref]
    return ambient === undefined || ambient.length === 0 ? undefined : { value: ambient, source: 'env' }
  }

  override async describe(ref: CredentialRef): Promise<CredentialInfo> {
    this.assertOpen('describe', ref)
    const stored = await (await this.readyEntry(`${REF_PREFIX}${ref}`)).getPassword()
    if (stored !== null && stored.length > 0) {
      return { configured: true, source: 'keyring', writable: true, masked: maskCredential(stored) }
    }
    const ambient = process.env[ref]
    return ambient === undefined || ambient.length === 0
      ? { configured: false, writable: true }
      : { configured: true, source: 'env', writable: true }
  }

  override async set(ref: CredentialRef, value: string): Promise<void> {
    if (value.length === 0) {
      throw /* plain-error: CredentialsProvider rejects invalid writes as thrown failures. */ new Error(`credentials-keyring: an empty value cannot be stored for "${ref}"; use unset`)
    }
    this.assertOpen('set', ref)
    await this.enqueue(async () => {
      await (await this.readyEntry(`${REF_PREFIX}${ref}`)).setPassword(value)
      this.notifyUpdated(ref)
    })
  }

  override async unset(ref: CredentialRef): Promise<void> {
    this.assertOpen('unset', ref)
    await this.enqueue(async () => {
      const deleted = await (await this.readyEntry(`${REF_PREFIX}${ref}`)).deletePassword()
      if (deleted) this.notifyUpdated(ref)
    })
  }

  override async readRecord(key: CredentialKey): Promise<CredentialRecord | undefined> {
    this.assertOpen('read', key)
    const serialized = await (await this.readyEntry(`${RECORD_PREFIX}${key}`)).getPassword()
    return serialized === null ? undefined : parseRecord(serialized)
  }

  override async describeRecord(key: CredentialKey): Promise<CredentialRecordInfo> {
    const record = await this.readRecord(key)
    return record === undefined
      ? { configured: false, writable: true }
      : { configured: true, kind: record.kind, writable: true }
  }

  override async listRecords(): Promise<readonly CredentialRecordEntry[]> {
    this.assertOpen('list')
    const entries = await this.internals.list(this.service)
    return entries.flatMap((entry) => {
      if (!entry.account.startsWith(RECORD_PREFIX)) return []
      const key = parseCredentialKey(entry.account.slice(RECORD_PREFIX.length))
      return [{ key, kind: parseRecord(entry.password).kind }]
    })
  }

  override async modifyRecord(
    key: CredentialKey,
    mutate: (current: CredentialRecord | undefined) => Promise<CredentialRecord | undefined>,
  ): Promise<CredentialRecord | undefined> {
    this.assertOpen('modify', key)
    return this.enqueue(async () => {
      const current = await this.readRecordUnchecked(key)
      const next = await mutate(current)
      if (next === undefined) return current
      await (await this.readyEntry(`${RECORD_PREFIX}${key}`)).setPassword(serializeRecord(next))
      this.notifyRecordUpdated(key)
      return next
    })
  }

  override async deleteRecord(key: CredentialKey): Promise<void> {
    this.assertOpen('delete', key)
    await this.enqueue(async () => {
      const deleted = await (await this.readyEntry(`${RECORD_PREFIX}${key}`)).deletePassword()
      if (deleted) this.notifyRecordUpdated(key)
    })
  }

  private async readyEntry(account: string): Promise<KeyringEntry> {
    await this.legacyMigration
    return this.internals.entry(this.service, account)
  }

  private async readRecordUnchecked(key: CredentialKey): Promise<CredentialRecord | undefined> {
    const serialized = await (await this.readyEntry(`${RECORD_PREFIX}${key}`)).getPassword()
    return serialized === null ? undefined : parseRecord(serialized)
  }

  private assertOpen(operation: string, subject?: string): void {
    if (!this.disposed) return
    throw /* plain-error: Calls after provider disposal violate the lifecycle contract. */ new Error(`credentials-keyring is disposed: cannot ${operation}${subject === undefined ? '' : ` "${subject}"`}`)
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const task = this.operations.then(operation)
    this.operations = task.then(() => undefined, () => undefined)
    return task
  }

  private async migrateLegacy(filename: string): Promise<void> {
    let text: string
    try {
      text = await readFile(filename, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw /* plain-error: Legacy credential migration is fatal when its source cannot be read. */ new Error('credentials-keyring: legacy credential file could not be read')
    }
    let document: unknown
    try {
      document = parseYaml(text)
    } catch (_invalidYaml) {
      // The YAML parser can quote source lines containing secrets.
      throw /* plain-error: Legacy credential migration is fatal when its source is malformed. */ new Error('credentials-keyring: legacy credential file is not valid YAML')
    }
    if (typeof document !== 'object' || document === null || Array.isArray(document)
      || !('version' in document) || document.version !== 1
      || !('refs' in document) || typeof document.refs !== 'object' || document.refs === null || Array.isArray(document.refs)
      || !('records' in document) || typeof document.records !== 'object' || document.records === null || Array.isArray(document.records)) {
      throw /* plain-error: Legacy credential migration is fatal when its source is malformed. */ new Error('credentials-keyring: legacy credential file has an unsupported format')
    }
    if (Object.keys(document).some(key => !['version', 'refs', 'records'].includes(key))) {
      throw /* plain-error: Legacy credential migration is fatal when its source is malformed. */ new Error('credentials-keyring: legacy credential file contains unknown top-level fields')
    }
    for (const [ref, value] of Object.entries(document.refs)) {
      if (!isCredentialRefName(ref) || typeof value !== 'string' || value.length === 0) {
        throw /* plain-error: Legacy credential migration is fatal when its source is malformed. */ new Error(`credentials-keyring: legacy reference "${ref}" is invalid`)
      }
      await this.internals.entry(this.service, `${REF_PREFIX}${ref}`).setPassword(value)
    }
    for (const [key, value] of Object.entries(document.records)) {
      parseCredentialKey(key)
      const record = parseRecord(JSON.stringify(value))
      await this.internals.entry(this.service, `${RECORD_PREFIX}${key}`).setPassword(serializeRecord(record))
    }
    try {
      await unlink(filename)
    } catch (error) {
      throw /* plain-error: Failed plaintext cleanup must surface so migration cannot appear complete. */ new Error('credentials-keyring: migrated legacy credentials but could not remove the plaintext file', { cause: error })
    }
  }
}

export default KeyringCredentialProvider
