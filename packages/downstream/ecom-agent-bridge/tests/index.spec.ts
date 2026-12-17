import { describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { apply, inject, name } from '../src/index.ts'
import { activateBridge } from '../src/plugin.ts'

vi.mock('../src/plugin.ts', () => ({
  activateBridge: vi.fn(async () => {}),
  createDefaultBridgeDependencies: vi.fn(() => ({})),
}))

const CONFIG = {
  chromeExecutablePath: 'C:\\Chrome\\chrome.exe',
  chromeStartupTimeoutMs: 30_000,
  chromeExitTimeoutMs: 15_000,
  templateRoot: 'C:\\bridge\\templates',
  templateMarkerPath: 'C:\\bridge\\template.json',
  profileRoot: 'C:\\bridge\\profiles',
  workspaceRoot: 'C:\\bridge\\workspaces',
  extensionId: 'dlioojcceacbffnbinpchecondjfkaje',
  loginSkillName: 'platform-login',
  reportSkillName: 'report-generation',
}

describe('bridge plugin entry', () => {
  it('exports named Loader metadata and activates with validated configuration', async () => {
    const context = Object.create(null) as Context

    await apply(context, CONFIG)

    expect(name).toBe('ecom-agent-bridge')
    expect(inject).toEqual(['agentDefaultModel', 'agents', 'skills'])
    expect(activateBridge).toHaveBeenCalledWith(context, CONFIG, expect.any(Object))
  })
})
