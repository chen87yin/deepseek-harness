import { describe, expect, it } from 'vitest'
import { Config, validateBridgeConfig } from '../src/config.ts'
import { BRIDGE_ERROR_CODES, BridgeError } from '../src/error.ts'
import {
  BRIDGE_METHODS,
  BridgeHelloSchema,
  BridgeRequestSchema,
} from '../src/protocol.ts'

const VALID_CONFIG = {
  chromeExecutablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  chromeStartupTimeoutMs: 30_000,
  chromeExitTimeoutMs: 15_000,
  templateRoot: 'C:\\Users\\user\\AppData\\Local\\ecom-chrom-bridge',
  templateMarkerPath: 'C:\\Users\\user\\AppData\\Local\\ecom-chrom-bridge\\chrome-template.json',
  profileRoot: 'C:\\Users\\user\\AppData\\Local\\DeepSeek Harness\\ecom-agent-bridge\\tasks',
  workspaceRoot: 'C:\\Users\\user\\AppData\\Local\\ecom-chrom-bridge\\jobs',
  extensionId: 'dlioojcceacbffnbinpchecondjfkaje',
  loginSkillName: 'platform-login',
} as const

describe('bridge protocol', () => {
  it('publishes the exact six public methods', () => {
    expect(BRIDGE_METHODS).toEqual([
      'bridge.syncChromeTemplate',
      'bridge.loginPlatform',
      'bridge.closeBrowser',
      'bridge.generateReport',
      'bridge.cancelOperation',
      'bridge.resetSession',
    ])
  })

  it('publishes the exact fourteen public error codes', () => {
    expect(BRIDGE_ERROR_CODES).toEqual([
      'TEMPLATE_NOT_READY',
      'TEMPLATE_INVALID',
      'BRIDGE_SESSION_BUSY',
      'NO_ACTIVE_BROWSER',
      'BROWSER_STILL_OPEN',
      'CHROME_CLOSE_FAILED',
      'CHROME_LAUNCH_FAILED',
      'LOGIN_FAILED',
      'LOGIN_CANCELLED',
      'PROFILE_CLEANUP_FAILED',
      'REPORT_GENERATION_FAILED',
      'REPORT_CANCELLED',
      'INVALID_WORKSPACE',
      'BRIDGE_RESET_FAILED',
    ])
  })

  it('accepts only protocol version 1 caller authentication', () => {
    expect(BridgeHelloSchema.parse({
      type: 'bridge.hello',
      protocolVersion: 1,
      role: 'caller',
      authToken: 'token',
    })).toEqual({
      type: 'bridge.hello',
      protocolVersion: 1,
      role: 'caller',
      authToken: 'token',
    })

    expect(() => BridgeHelloSchema.parse({
      type: 'bridge.hello',
      protocolVersion: 2,
      role: 'caller',
      authToken: 'token',
    })).toThrow()
  })

  it.each([
    ['bridge.syncChromeTemplate', {
      state: 'ready',
      templateDirectory: 'C:\\template',
      extensionId: VALID_CONFIG.extensionId,
      extensionVersion: '0.1.0',
      chromeVersion: '147.0.0.0',
      initializedAt: '2026-12-16T10:00:00.000Z',
      reason: null,
    }],
    ['bridge.loginPlatform', {
      bridgeSessionId: 'session-1',
      loginProfiles: [{
        platform: 'TAOBAO',
        loginUrl: 'https://example.test/login',
        loginAccount: 'account',
        loginPassword: 'secret',
      }],
    }],
    ['bridge.closeBrowser', {
      bridgeSessionId: 'session-1',
      reason: 'completed',
    }],
    ['bridge.generateReport', {
      bridgeSessionId: 'session-2',
      workspaceDirectory: 'C:\\workspace',
      skillName: 'inventory-weekly-report',
      shopName: '南窗物香氛旗舰店',
    }],
    ['bridge.cancelOperation', {
      bridgeSessionId: 'session-1',
      target: 'login',
      reason: 'USER_CANCELLED',
    }],
    ['bridge.resetSession', {}],
  ] as const)('%s accepts its strict request fields', (method, params) => {
    expect(BridgeRequestSchema.parse({
      type: 'request',
      requestId: '2f8fbc6e-3df4-4a0a-9dc1-45c7995df0be',
      method,
      params,
    })).toMatchObject({ method, params })
  })

  it('rejects unknown methods, missing fields, and extra fields', () => {
    expect(() => BridgeRequestSchema.parse({
      type: 'request',
      requestId: '2f8fbc6e-3df4-4a0a-9dc1-45c7995df0be',
      method: 'bridge.unknown',
      params: {},
    })).toThrow()

    expect(() => BridgeRequestSchema.parse({
      type: 'request',
      requestId: '2f8fbc6e-3df4-4a0a-9dc1-45c7995df0be',
      method: 'bridge.closeBrowser',
      params: { bridgeSessionId: 'session-1' },
    })).toThrow()

    expect(() => BridgeRequestSchema.parse({
      type: 'request',
      requestId: '2f8fbc6e-3df4-4a0a-9dc1-45c7995df0be',
      method: 'bridge.closeBrowser',
      params: { bridgeSessionId: 'session-1', reason: 'completed', loginPassword: 'secret' },
    })).toThrow()

    expect(() => BridgeRequestSchema.parse({
      type: 'request',
      requestId: '2f8fbc6e-3df4-4a0a-9dc1-45c7995df0be',
      method: 'bridge.resetSession',
      params: { bridgeSessionId: 'session-1' },
    })).toThrow()
  })

  it('requires a nonblank report skill name', () => {
    expect(() => BridgeRequestSchema.parse({
      type: 'request',
      requestId: '2f8fbc6e-3df4-4a0a-9dc1-45c7995df0be',
      method: 'bridge.generateReport',
      params: {
        bridgeSessionId: 'session-2',
        workspaceDirectory: 'C:\\workspace',
        shopName: '测试店铺',
      },
    })).toThrow()
    expect(() => BridgeRequestSchema.parse({
      type: 'request',
      requestId: '2f8fbc6e-3df4-4a0a-9dc1-45c7995df0be',
      method: 'bridge.generateReport',
      params: {
        bridgeSessionId: 'session-2',
        workspaceDirectory: 'C:\\workspace',
        skillName: '  ',
        shopName: '测试店铺',
      },
    })).toThrow()
  })

  it('requires a nonblank report shop name', () => {
    expect(() => BridgeRequestSchema.parse({
      type: 'request',
      requestId: '2f8fbc6e-3df4-4a0a-9dc1-45c7995df0be',
      method: 'bridge.generateReport',
      params: {
        bridgeSessionId: 'session-2',
        workspaceDirectory: 'C:\\workspace',
        skillName: 'inventory-weekly-report',
      },
    })).toThrow()
    expect(() => BridgeRequestSchema.parse({
      type: 'request',
      requestId: '2f8fbc6e-3df4-4a0a-9dc1-45c7995df0be',
      method: 'bridge.generateReport',
      params: {
        bridgeSessionId: 'session-2',
        workspaceDirectory: 'C:\\workspace',
        skillName: 'inventory-weekly-report',
        shopName: '  ',
      },
    })).toThrow()
  })
})

describe('bridge errors', () => {
  it('uses a safe fixed message and keeps causes out of serialized output', () => {
    const error = new BridgeError('LOGIN_FAILED', {
      cause: new Error('password=super-secret-token'),
    })

    expect(error.name).toBe('BridgeError')
    expect(error.code).toBe('LOGIN_FAILED')
    expect(error.message).not.toContain('super-secret-token')
    expect(JSON.stringify(error)).not.toContain('super-secret-token')
  })
})

describe('bridge config', () => {
  it('accepts absolute Windows paths, positive timeouts, extension id, and skill names', () => {
    const resolved = Config(VALID_CONFIG)
    expect(resolved).toEqual(VALID_CONFIG)
    expect(validateBridgeConfig(resolved)).toBe(resolved)
  })

  it.each([
    ['relative Chrome path', { chromeExecutablePath: 'chrome.exe' }],
    ['relative template root', { templateRoot: 'relative\\templates' }],
    ['empty login skill', { loginSkillName: '  ' }],
    ['zero startup timeout', { chromeStartupTimeoutMs: 0 }],
    ['negative exit timeout', { chromeExitTimeoutMs: -1 }],
    ['invalid extension id', { extensionId: 'not-an-extension-id' }],
  ] as const)('rejects %s', (_label, override) => {
    expect(() => Config({ ...VALID_CONFIG, ...override })).toThrow()
  })

  it('rejects non-safe integer runtime bounds after schema resolution', () => {
    expect(() => validateBridgeConfig({
      ...VALID_CONFIG,
      chromeStartupTimeoutMs: Number.POSITIVE_INFINITY,
    })).toThrow('bridge timeouts must be positive safe integers')
    expect(() => validateBridgeConfig({
      ...VALID_CONFIG,
      chromeExitTimeoutMs: Number.NaN,
    })).toThrow('bridge timeouts must be positive safe integers')
  })
})
