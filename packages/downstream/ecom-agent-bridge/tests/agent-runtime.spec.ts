import { describe, expect, it, vi } from 'vitest'
import type { Agent, AgentHandle } from '@deepseek-ai/dsh-agent'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Context } from '@deepseek-ai/cordis'
import type { ReasoningEffortId, UserMessage } from '@deepseek-ai/dsh-llm'
import type { SkillDefinition } from '@deepseek-ai/dsh-skill'
import { runSkill, type SkillRuntimeServices } from '../src/agent-runtime.ts'

const SKILL: SkillDefinition = {
  name: 'platform-login',
  description: 'Log in to the configured platform',
  invocation: { modelInvocable: true, userInvocable: true },
  source: 'runtime',
  provider: 'test',
  content: 'Navigate to the configured platform and verify the account.',
}
const FAKE_CONTEXT = Object.create(null) as Context
const DEFAULT_SELECTION = {
  provider: 'default-provider',
  model: 'default-model',
  reasoningEffort: brandString<ReasoningEffortId>('high'),
}

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function runtime(handle?: AgentHandle, skill: SkillDefinition | null = SKILL) {
  const create = vi.fn(async (options: Parameters<SkillRuntimeServices['agents']['create']>[0]) => {
    if (handle === undefined) throw new Error('create failed')
    await options.setup?.(FAKE_CONTEXT, handle.agent)
    return handle
  })
  const get = vi.fn(async () => skill ?? undefined)
  const services = {
    agents: { create },
    skills: { get },
    agentDefaultModel: { currentSelection: () => DEFAULT_SELECTION },
  } as SkillRuntimeServices
  return { services, create, get }
}

function agentHandle(options: {
  idle?: Promise<void>
  followup?: (message: UserMessage) => void
  cancel?: (cause: unknown) => void
} = {}) {
  const idle = options.idle ?? Promise.resolve()
  const cancel = vi.fn(options.cancel ?? (() => {}))
  const followup = vi.fn(options.followup ?? (() => {}))
  const dispose = vi.fn(async () => {})
  const session = Object.assign(Object.create(null) as Agent['session'], {
    id: brandString<Agent['session']['id']>('bridge-runtime-agent'),
  })
  const agent = Object.assign(Object.create(null) as Agent, {
    session,
    followup,
    cancel,
    whenIdle: vi.fn(async () => {
      await idle
    }),
  })
  return {
    handle: { agent, dispose } as AgentHandle,
    agent,
    followup,
    cancel,
    dispose,
  }
}

describe('runSkill', () => {
  it('renders the configured skill into one agent turn and disposes the handle', async () => {
    const fake = agentHandle()
    const test = runtime(fake.handle)
    let setupAgent: Agent | undefined

    const result = await runSkill(test.services, {
      kind: 'login',
      bridgeSessionId: 'report:job-1:attempt:1',
      cwd: 'C:\\workspace',
      skillName: 'platform-login',
      message: 'Complete the requested login.',
      setup: (_ctx, agent) => {
        setupAgent = agent
      },
      accept: () => 'accepted',
    })

    expect(result).toEqual({ status: 'completed', value: 'accepted' })
    expect(test.get).toHaveBeenCalledWith('platform-login', expect.objectContaining({ cwd: 'C:\\workspace' }))
    expect(test.create).toHaveBeenCalledOnce()
    const options = test.create.mock.calls[0]![0]
    expect(options.sessionId).toMatch(/^bridge:[a-f0-9]{64}:login:/u)
    expect(options.sessionId).not.toContain('report:job-1:attempt:1')
    expect(options.meta).toEqual({ cwd: 'C:\\workspace' })
    expect(options.agentOptions).toEqual(DEFAULT_SELECTION)
    expect(setupAgent).toBe(fake.agent)
    expect(fake.followup).toHaveBeenCalledOnce()
    const message = fake.followup.mock.calls[0]![0]
    const text = message.content[0]
    expect(text).toMatchObject({ type: 'text' })
    expect(text?.type === 'text' ? text.text : '').toContain('<skill_content name="platform-login">')
    expect(text?.type === 'text' ? text.text : '').toContain('Complete the requested login.')
    expect(fake.dispose).toHaveBeenCalledOnce()
  })

  it('gives the temporary Agent full access before its first turn', async () => {
    const fake = agentHandle()
    const test = runtime(fake.handle)
    const set = vi.fn()

    await runSkill({
      ...test.services,
      permissionPresets: {
        names: ['workspace-write', 'danger-full-access'],
        set,
      },
    }, {
      kind: 'report',
      bridgeSessionId: 'session-1',
      cwd: 'C:\\workspace',
      skillName: 'platform-login',
      message: 'Generate.',
    })

    expect(set).toHaveBeenCalledWith(fake.agent.session, 'danger-full-access')
    expect(set.mock.invocationCallOrder[0]).toBeLessThan(fake.followup.mock.invocationCallOrder[0]!)
  })

  it('returns a coded failure when the full-access preset is unavailable', async () => {
    const fake = agentHandle()
    const test = runtime(fake.handle)

    const result = await runSkill({
      ...test.services,
      permissionPresets: {
        names: ['workspace-write'],
        set: vi.fn(),
      },
    }, {
      kind: 'report',
      bridgeSessionId: 'session-1',
      cwd: 'C:\\workspace',
      skillName: 'platform-login',
      message: 'Generate.',
    })

    expect(result).toMatchObject({
      status: 'failed',
      error: { code: 'BRIDGE_RUNTIME_CONFIGURATION_INVALID' },
    })
    expect(fake.followup).not.toHaveBeenCalled()
    expect(fake.dispose).toHaveBeenCalledOnce()
  })

  it('cancels the owned agent and returns cancelled after abort', async () => {
    const idle = deferred()
    let cancelCause: unknown
    const fake = agentHandle({
      idle: idle.promise,
      cancel: (cause) => {
        cancelCause = cause
        idle.resolve()
      },
    })
    const test = runtime(fake.handle)
    const controller = new AbortController()
    const running = runSkill(test.services, {
      kind: 'login',
      bridgeSessionId: 'session-1',
      cwd: 'C:\\workspace',
      skillName: 'platform-login',
      message: 'Log in.',
      signal: controller.signal,
      accept: () => 'must not be read',
    })
    await vi.waitFor(() => {
      expect(fake.followup).toHaveBeenCalledOnce()
    })

    controller.abort()

    await expect(running).resolves.toEqual({ status: 'cancelled' })
    expect(cancelCause).toEqual({ kind: 'user' })
    expect(fake.dispose).toHaveBeenCalledOnce()
  })

  it('returns failed when result acceptance fails and still disposes the agent', async () => {
    const fake = agentHandle()
    const test = runtime(fake.handle)
    const failure = new Error('login did not complete')

    const result = await runSkill(test.services, {
      kind: 'login',
      bridgeSessionId: 'session-1',
      cwd: 'C:\\workspace',
      skillName: 'platform-login',
      message: 'Log in.',
      accept: () => {
        throw failure
      },
    })

    expect(result).toEqual({ status: 'failed', error: failure })
    expect(fake.dispose).toHaveBeenCalledOnce()
  })

  it('returns failed before creating an agent when the skill is absent', async () => {
    const fake = agentHandle()
    const test = runtime(fake.handle, null)

    const result = await runSkill(test.services, {
      kind: 'report',
      bridgeSessionId: 'session-2',
      cwd: 'C:\\workspace',
      skillName: 'missing-skill',
      message: 'Generate.',
    })

    expect(result).toMatchObject({ status: 'failed' })
    expect(test.create).not.toHaveBeenCalled()
  })

  it('returns completed with undefined when no result reader is supplied', async () => {
    const fake = agentHandle()
    const test = runtime(fake.handle)

    await expect(runSkill(test.services, {
      kind: 'report',
      bridgeSessionId: 'session-2',
      cwd: 'C:\\workspace',
      skillName: 'platform-login',
      message: 'Generate.',
    })).resolves.toEqual({ status: 'completed', value: undefined })
  })

  it('stops before creating an agent when cancellation is already requested', async () => {
    const fake = agentHandle()
    const test = runtime(fake.handle)
    const controller = new AbortController()
    controller.abort()

    await expect(runSkill(test.services, {
      kind: 'login',
      bridgeSessionId: 'session-1',
      cwd: 'C:\\workspace',
      skillName: 'platform-login',
      message: 'Log in.',
      signal: controller.signal,
    })).resolves.toEqual({ status: 'cancelled' })
    expect(test.create).not.toHaveBeenCalled()
  })

  it('cancels an agent created just as cancellation arrives and classifies create rejection as cancelled', async () => {
    const fake = agentHandle()
    const controller = new AbortController()
    const services = {
      agents: {
        create: vi.fn(async (options: Parameters<SkillRuntimeServices['agents']['create']>[0]) => {
          controller.abort()
          await options.setup?.(FAKE_CONTEXT, fake.agent)
          return fake.handle
        }),
      },
      skills: { get: vi.fn(async () => SKILL) },
      agentDefaultModel: { currentSelection: () => DEFAULT_SELECTION },
    } as SkillRuntimeServices

    await expect(runSkill(services, {
      kind: 'login',
      bridgeSessionId: 'session-1',
      cwd: 'C:\\workspace',
      skillName: 'platform-login',
      message: 'Log in.',
      signal: controller.signal,
    })).resolves.toEqual({ status: 'cancelled' })
    expect(fake.cancel).toHaveBeenCalledWith({ kind: 'user' })

    const second = new AbortController()
    const rejecting = {
      agents: {
        create: vi.fn(async () => {
          second.abort()
          throw new Error('creation aborted')
        }),
      },
      skills: { get: vi.fn(async () => SKILL) },
      agentDefaultModel: { currentSelection: () => DEFAULT_SELECTION },
    } as SkillRuntimeServices
    await expect(runSkill(rejecting, {
      kind: 'report',
      bridgeSessionId: 'session-2',
      cwd: 'C:\\workspace',
      skillName: 'platform-login',
      message: 'Generate.',
      signal: second.signal,
    })).resolves.toEqual({ status: 'cancelled' })
  })
})
