// @vitest-environment node
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { credentialKey, credentialRef } from '@deepseek-ai/dsh-credentials'
import KeyringCredentialProvider, { type KeyringEntry, type KeyringInternals } from '../src/index.ts'

const cleanups: Array<() => Promise<unknown>> = []

afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!()
})

function fixture() {
  const values = new Map<string, string>()
  const entry = (account: string): KeyringEntry => ({
    getPassword: async () => values.get(account) ?? null,
    setPassword: async (value) => { values.set(account, value) },
    deletePassword: async () => {
      return values.delete(account)
    },
  })
  const internals: KeyringInternals = {
    entry: (_service, account) => entry(account),
    list: async () => [...values].map(([account, password]) => ({ account, password })),
  }
  const ctx = new Context()
  cleanups.push(() => ctx.fiber.dispose())
  return { ctx, values, internals }
}

it('stores references and records through the keyring adapter', async () => {
  const { ctx, values, internals } = fixture()
  new KeyringCredentialProvider(ctx, { service: 'test-service' }, internals)
  const ref = credentialRef('DEEPSEEK_API_KEY')
  const key = credentialKey('enterprise-account', 'session')

  await ctx.credentials.set(ref, 'sk-secret-value')
  expect(await ctx.credentials.resolve(ref)).toEqual({ value: 'sk-secret-value', source: 'keyring' })
  expect(await ctx.credentials.describe(ref)).toMatchObject({
    configured: true,
    source: 'keyring',
    writable: true,
  })

  await ctx.credentials.modifyRecord(key, async () => ({
    kind: 'grant',
    payload: { accessToken: 'access', refreshToken: 'refresh' },
  }))
  expect(await ctx.credentials.readRecord(key)).toMatchObject({
    kind: 'grant',
    payload: { accessToken: 'access', refreshToken: 'refresh' },
  })
  expect(await ctx.credentials.listRecords()).toEqual([{ key, kind: 'grant' }])
  expect(values.get(`ref:${ref}`)).toBe('sk-secret-value')
})

it('removes keyring values and falls back to the launch environment', async () => {
  const { ctx, internals } = fixture()
  new KeyringCredentialProvider(ctx, { service: 'test-service' }, internals)
  const ref = credentialRef('DEEPSEEK_API_KEY')
  const previous = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'env-value'
  cleanups.push(async () => {
    if (previous === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = previous
  })

  await ctx.credentials.set(ref, 'stored-value')
  await ctx.credentials.unset(ref)

  expect(await ctx.credentials.resolve(ref)).toEqual({ value: 'env-value', source: 'env' })
})

it('migrates and removes the legacy plaintext credential document', async () => {
  const { ctx, values, internals } = fixture()
  const directory = mkdtempSync(join(tmpdir(), 'dsh-keyring-migration-'))
  cleanups.push(() => {
    rmSync(directory, { recursive: true, force: true })
    return Promise.resolve()
  })
  const legacyFile = join(directory, '.credentials.yaml')
  writeFileSync(legacyFile, JSON.stringify({
    version: 1,
    refs: { DEEPSEEK_API_KEY: 'legacy-key' },
    records: {
      'enterprise-account/session': {
        kind: 'grant',
        payload: { accessToken: 'legacy-access', refreshToken: 'legacy-refresh' },
      },
    },
  }))
  new KeyringCredentialProvider(ctx, { service: 'test-service', legacyFile }, internals)

  expect(await ctx.credentials.resolve(credentialRef('DEEPSEEK_API_KEY'))).toEqual({
    value: 'legacy-key',
    source: 'keyring',
  })
  expect(await ctx.credentials.readRecord(credentialKey('enterprise-account', 'session'))).toMatchObject({
    kind: 'grant',
    payload: { accessToken: 'legacy-access', refreshToken: 'legacy-refresh' },
  })
  expect(values.size).toBe(2)
  expect(existsSync(legacyFile)).toBe(false)
})

it.each(['omitted', 'null'] as const)('migrates records when the legacy refs section is %s', async (section) => {
  const { ctx, internals } = fixture()
  const directory = mkdtempSync(join(tmpdir(), 'dsh-keyring-migration-'))
  cleanups.push(() => {
    rmSync(directory, { recursive: true, force: true })
    return Promise.resolve()
  })
  const legacyFile = join(directory, '.credentials.yaml')
  writeFileSync(legacyFile, JSON.stringify({
    version: 1,
    ...(section === 'null' ? { refs: null } : {}),
    records: {
      'enterprise-account/session': {
        kind: 'grant',
        payload: { accessToken: 'legacy-access', refreshToken: 'legacy-refresh' },
      },
    },
  }))
  new KeyringCredentialProvider(ctx, { service: 'test-service', legacyFile }, internals)

  expect(await ctx.credentials.describe(credentialRef('DEEPSEEK_API_KEY'))).toEqual({
    configured: false,
    writable: true,
  })
  expect(await ctx.credentials.readRecord(credentialKey('enterprise-account', 'session'))).toMatchObject({
    kind: 'grant',
    payload: { accessToken: 'legacy-access', refreshToken: 'legacy-refresh' },
  })
  expect(existsSync(legacyFile)).toBe(false)
})

it.each(['omitted', 'null'] as const)('migrates references when the legacy records section is %s', async (section) => {
  const { ctx, internals } = fixture()
  const directory = mkdtempSync(join(tmpdir(), 'dsh-keyring-migration-'))
  cleanups.push(() => {
    rmSync(directory, { recursive: true, force: true })
    return Promise.resolve()
  })
  const legacyFile = join(directory, '.credentials.yaml')
  writeFileSync(legacyFile, JSON.stringify({
    version: 1,
    refs: { DEEPSEEK_API_KEY: 'legacy-key' },
    ...(section === 'null' ? { records: null } : {}),
  }))
  new KeyringCredentialProvider(ctx, { service: 'test-service', legacyFile }, internals)

  expect(await ctx.credentials.describe(credentialRef('DEEPSEEK_API_KEY'))).toMatchObject({
    configured: true,
    source: 'keyring',
    writable: true,
  })
  expect(await ctx.credentials.readRecord(credentialKey('enterprise-account', 'session'))).toBeUndefined()
  expect(existsSync(legacyFile)).toBe(false)
})
