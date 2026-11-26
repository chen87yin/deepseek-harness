import { Context } from '@deepseek-ai/cordis'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { awaitEnterpriseModelCatalog } from '../src/model-startup.ts'

describe('Desktop Host model startup', () => {
  it('waits for a mounted enterprise gateway to register its provider', async () => {
    const ctx = new Context()
    const record = vi.fn()
    let registered = false
    const refresh = vi.fn(async () => { registered = true })
    ctx.provide('enterpriseModelGateway', { refresh })
    ctx.provide('llm', { listProviders: () => registered ? [{ id: 'enterprise-model-gateway' }] : [] })

    await awaitEnterpriseModelCatalog(ctx, {
      expectsProvider: true, retryDelaysMs: [0], diagnostics: { record },
    })

    expect(refresh).toHaveBeenCalledOnce()
    expect(record.mock.calls.map(([event]) => event)).toEqual([
      'startup-begin', 'services', 'refresh-begin', 'refresh-resolved', 'provider-ready',
    ])
  })

  it('does not delay a cold start without an account scope', async () => {
    const ctx = new Context()
    const refresh = vi.fn(async () => {})
    ctx.provide('enterpriseModelGateway', { refresh })

    const record = vi.fn()
    await expect(awaitEnterpriseModelCatalog(ctx, {
      expectsProvider: false, diagnostics: { record },
    })).resolves.toBeUndefined()

    expect(refresh).not.toHaveBeenCalled()
    expect(record).toHaveBeenCalledExactlyOnceWith('startup-begin', expect.any(Object))
  })

  it('retries a briefly unavailable enterprise session after login', async () => {
    const ctx = new Context()
    let calls = 0
    let registered = false
    ctx.provide('enterpriseModelGateway', {
      refresh: vi.fn(async () => {
        calls += 1
        if (calls === 1) throw Object.assign(new Error('session not ready'), { code: 'NO_SESSION' })
        registered = true
      }),
    })
    ctx.provide('llm', { listProviders: () => registered ? [{ id: 'enterprise-model-gateway' }] : [] })
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await awaitEnterpriseModelCatalog(ctx, {
      expectsProvider: true, retryDelaysMs: [0, 0], diagnostics: { record: (event, fields = {}) => {
        expect(event).toBeTypeOf('string')
        expect(fields).toBeTypeOf('object')
      } },
    })

    expect(calls).toBe(2)
    expect(warning).not.toHaveBeenCalled()
    warning.mockRestore()
  })

  it('reports an unexpected synchronization failure after the bounded wait', async () => {
    const ctx = new Context()
    const failure = new Error('catalog unavailable')
    ctx.provide('enterpriseModelGateway', { refresh: vi.fn(async () => { throw failure }) })
    ctx.provide('llm', { listProviders: () => [] })
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await awaitEnterpriseModelCatalog(ctx, {
      expectsProvider: true, retryDelaysMs: [0], diagnostics: { record: () => {} },
    })

    expect(warning).toHaveBeenCalledWith('desktop host: initial model catalog synchronization failed', failure)
    warning.mockRestore()
  })

  it('writes JSONL diagnostics under the Desktop profile', async () => {
    const projectDir = await mkdtemp(join(tmpdir(), 'dsh-model-startup-'))
    try {
      const ctx = new Context()
      let registered = false
      ctx.provide('enterpriseModelGateway', { refresh: async () => { registered = true } })
      ctx.provide('llm', { listProviders: () => registered ? [{ id: 'enterprise-model-gateway' }] : [] })

      await awaitEnterpriseModelCatalog(ctx, {
        expectsProvider: true, retryDelaysMs: [0], projectDir,
      })

      const text = await readFile(join(projectDir, 'logs', 'desktop-model-startup.jsonl'), 'utf8')
      const events = text.trim().split('\n').map(line => (JSON.parse(line) as { event: string }).event)
      expect(events).toContain('startup-begin')
      expect(events.at(-1)).toBe('provider-ready')
      expect(text).not.toContain('authorization')
    } finally {
      await rm(projectDir, { recursive: true, force: true })
    }
  })
})
