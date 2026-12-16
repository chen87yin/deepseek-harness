import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { BridgeAgentRunner } from '../src/agent-runtime.ts'
import type { BridgeConfig } from '../src/config.ts'
import { activateBridge } from '../src/plugin.ts'

const roots: string[] = []

async function config(): Promise<BridgeConfig> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-bridge-plugin-'))
  roots.push(root)
  return {
    chromeExecutablePath: 'C:\\Chrome\\chrome.exe',
    chromeStartupTimeoutMs: 30_000,
    chromeExitTimeoutMs: 15_000,
    templateRoot: join(root, 'templates'),
    templateMarkerPath: join(root, 'template.json'),
    profileRoot: join(root, 'profiles'),
    workspaceRoot: join(root, 'jobs'),
    extensionId: 'dlioojcceacbffnbinpchecondjfkaje',
    loginSkillName: 'platform-login',
    reportSkillName: 'report-generation',
  }
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('bridge plugin activation', () => {
  it('cleans residual state before accepting callers and closes the server on disposal', async () => {
    const events: string[] = []
    let dispose: (() => Promise<void>) | undefined
    const ctx = {
      agents: {},
      skills: {},
      effect(create: () => Promise<void>) {
        dispose = create()
        return () => {}
      },
    } as Context
    const chrome = {
      endAllChrome: async () => {},
      cleanupResiduals: async () => {
        events.push('cleanup')
      },
      createSession: async () => {
        throw new Error('unexpected create')
      },
      closeSession: async () => {},
    }
    const server = {
      start: async () => {
        events.push('start')
        return {
          protocolVersion: 1 as const,
          pipeName: 'pipe',
          authToken: 'token',
          pid: 1,
          startedAt: '2026-12-16T10:00:00.000Z',
        }
      },
      stopAccepting: () => {
        events.push('stop-accepting')
      },
      close: async () => {
        events.push('close')
      },
    }
    const agentRunner: BridgeAgentRunner = {
      run: async () => ({ status: 'completed', value: undefined }),
    }

    await activateBridge(ctx, await config(), { chrome, server, agentRunner })

    expect(events).toEqual(['cleanup', 'start'])
    await dispose!()
    expect(events).toEqual(['cleanup', 'start', 'stop-accepting', 'close'])
  })

  it('rolls back when the pipe cannot start', async () => {
    const events: string[] = []
    const ctx = {
      agents: {},
      skills: {},
      effect(create: () => Promise<void>) {
        create()
        return () => {}
      },
    } as Context
    const chrome = {
      endAllChrome: async () => {},
      cleanupResiduals: async () => {
        events.push('cleanup')
      },
      createSession: async () => {
        throw new Error('unexpected create')
      },
      closeSession: async () => {},
    }
    const server = {
      start: async () => {
        events.push('start')
        throw new Error('pipe failed')
      },
      stopAccepting: () => {
        events.push('stop-accepting')
      },
      close: async () => {
        events.push('close')
      },
    }
    const agentRunner: BridgeAgentRunner = {
      run: async () => ({ status: 'completed', value: undefined }),
    }

    await expect(activateBridge(ctx, await config(), { chrome, server, agentRunner }))
      .rejects.toThrow('pipe failed')
    expect(events).toEqual(['cleanup', 'start', 'stop-accepting', 'close'])
  })
})
