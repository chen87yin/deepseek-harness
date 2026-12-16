import { describe, expect, it, vi } from 'vitest'
import type { Agent, AgentHandle } from '@deepseek-ai/dsh-agent'
import type { Context } from '@deepseek-ai/cordis'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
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

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function runtime(handle: AgentHandle | undefined = undefined, skill: SkillDefinition | null = SKILL) {
  const create = vi.fn(async (options: Parameters<SkillRuntimeServices['agents']['create']>[0]) => {
    if (handle === undefined) throw new Error('create failed')
    await options.setup?.({} as Context, handle.agent)
    return handle
  })
  const get = vi.fn(async () => skill ?? undefined)
  const services = { agents: { create }, skills: { get } } as SkillRuntimeServices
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
  const agent = {
    followup,
    cancel,
    whenIdle: vi.fn(async () => await idle),
  } as Agent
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
    expect(setupAgent).toBe(fake.agent)
    expect(fake.followup).toHaveBeenCalledOnce()
    const message = fake.followup.mock.calls[0]![0]
    const text = message.content[0]
    expect(text).toMatchObject({ type: 'text' })
    expect(text?.type === 'text' ? text.text : '').toContain('<skill_content name="platform-login">')
    expect(text?.type === 'text' ? text.text : '').toContain('Complete the requested login.')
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
    await vi.waitFor(() => expect(fake.followup).toHaveBeenCalledOnce())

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
})
