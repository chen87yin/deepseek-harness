// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest'
import { credentialKey } from '@deepseek-ai/dsh-credentials'

const native = vi.hoisted(() => ({
  password: null as string | null,
  calls: [] as Array<{ service: string; account: string }>,
}))

vi.mock('@napi-rs/keyring', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@napi-rs/keyring')>()
  class Entry {
    constructor(service: string, account: string) {
      native.calls.push({ service, account })
    }

    getPassword(): string | null {
      return native.password
    }
  }
  return { ...actual, Entry }
})

import { readCredentialRecordSync } from '../src/index.ts'

beforeEach(() => {
  native.password = null
  native.calls.length = 0
})

it('reads an absent record from the default service', () => {
  const key = credentialKey('enterprise-account', 'session')

  expect(readCredentialRecordSync(key)).toBeUndefined()
  expect(native.calls).toEqual([{
    service: 'com.shine-ai.harness.credentials',
    account: 'record:enterprise-account/session',
  }])
})

it('parses a serialized grant from an explicit service', () => {
  const record = {
    kind: 'grant',
    payload: { accessToken: 'access', refreshToken: 'refresh' },
  } as const
  native.password = JSON.stringify(record)

  expect(readCredentialRecordSync(
    credentialKey('enterprise-account', 'session'),
    'test-service',
  )).toEqual(record)
  expect(native.calls).toEqual([{
    service: 'test-service',
    account: 'record:enterprise-account/session',
  }])
})

it('rejects invalid serialized JSON', () => {
  native.password = '{'

  expect(() => readCredentialRecordSync(credentialKey('enterprise-account', 'session')))
    .toThrow('credentials-keyring: stored record is not JSON')
})
