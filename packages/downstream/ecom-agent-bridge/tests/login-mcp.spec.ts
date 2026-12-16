import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'

const mcp = vi.hoisted(() => ({
  next: undefined as {
    ready: Promise<unknown>
    dispose: ReturnType<typeof vi.fn>
  } | undefined,
  mounts: [] as Array<{ owner: unknown; config: unknown }>,
}))

vi.mock('@deepseek-ai/dsh-mcp-client', () => ({
  McpClientHost: class {
    constructor(readonly owner: unknown) {}
    mount(config: unknown) {
      mcp.mounts.push({ owner: this.owner, config })
      return mcp.next!
    }
  },
  Config: (input: unknown) => input,
}))

import { mountLoginTools, mountPlaywrightBrowser } from '../src/login-tools.ts'

function context() {
  const isolatedNames: string[] = []
  const disposers: Array<() => unknown> = []
  const tools = {
    setRoot: vi.fn(() => () => {}),
    register: vi.fn(() => () => {}),
  }
  const ctx = Object.assign(Object.create(null) as Context, {
    tools,
    isolate(name: string) {
      isolatedNames.push(name)
      return ctx
    },
    effect(create: () => () => unknown) {
      disposers.push(create())
      return () => {}
    },
  })
  return { ctx, tools, isolatedNames, disposers }
}

afterEach(() => {
  mcp.next = undefined
  mcp.mounts.length = 0
})

describe('mountPlaywrightBrowser', () => {
  it('mounts Playwright MCP in attach-only mode and disposes it with the Agent scope', async () => {
    const dispose = vi.fn(async () => undefined)
    mcp.next = { ready: Promise.resolve({ status: 'ready' }), dispose }
    const fake = context()
    process.env.PLAYWRIGHT_MCP_TEST_OVERRIDE = 'inherited'
    try {
      await mountPlaywrightBrowser(fake.ctx, 'ws://127.0.0.1:9222/devtools/browser/test', process.cwd())
    } finally {
      delete process.env.PLAYWRIGHT_MCP_TEST_OVERRIDE
    }

    expect(fake.isolatedNames).toEqual(['mcpClientHost'])
    const mounted = mcp.mounts[0] as { config: {
      transport: string
      serverName: string
      command: string
      args: string[]
      env: Record<string, string>
      cwd: string
      failOnStartupError: boolean
      reconnect: { enabled: boolean }
    } }
    expect(mounted.config).toMatchObject({
      transport: 'stdio',
      serverName: 'playwright-mcp',
      command: process.execPath,
      cwd: process.cwd(),
      env: { PLAYWRIGHT_MCP_TEST_OVERRIDE: '' },
      failOnStartupError: true,
      reconnect: { enabled: false },
    })
    expect(mounted.config.args).toEqual(expect.arrayContaining([
      '--browser',
      'chromium',
      '--cdp-endpoint',
      'ws://127.0.0.1:9222/devtools/browser/test',
    ]))
    expect(mounted.config.args).not.toContain('--isolated')
    expect(fake.disposers).toHaveLength(1)
    await fake.disposers[0]?.()
    expect(dispose).toHaveBeenCalledOnce()
  })

  it('disposes a partially mounted MCP instance when startup fails', async () => {
    const dispose = vi.fn(async () => undefined)
    const ready = Promise.reject(new Error('mcp startup failed'))
    void ready.catch(() => undefined)
    mcp.next = { ready, dispose }
    const fake = context()

    await expect(mountPlaywrightBrowser(fake.ctx, 'ws://browser', process.cwd()))
      .rejects.toThrow('mcp startup failed')
    expect(dispose).toHaveBeenCalledOnce()
    expect(fake.disposers).toHaveLength(0)
  })

  it('uses Playwright MCP as the default browser mount for a login Agent', async () => {
    const dispose = vi.fn(async () => undefined)
    mcp.next = { ready: Promise.resolve({ status: 'ready' }), dispose }
    const fake = context()
    const root = await mkdtemp(join(tmpdir(), 'dsh-bridge-login-mcp-'))
    const profileDirectory = join(root, 'profile')

    try {
      const control = await mountLoginTools(fake.ctx, {
        chrome: {
          bridgeSessionId: 'session-1',
          profileDirectory,
          cdpEndpoint: 'ws://browser',
          process: { pid: 1, executablePath: 'chrome.exe', commandLine: '' },
          close: async () => {},
        },
        profiles: [{
          platform: 'TAOBAO',
          loginUrl: 'https://example.test/login',
          loginAccount: 'account',
          loginPassword: 'secret',
        }],
      })

      expect(control.result()).toBeUndefined()
      expect(mcp.mounts).toHaveLength(1)
      expect(mcp.mounts[0]?.config).toMatchObject({
        cwd: join(root, 'login-workspace'),
      })
      expect(fake.tools.setRoot).toHaveBeenCalledOnce()
      expect(fake.tools.register).toHaveBeenCalledTimes(2)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
