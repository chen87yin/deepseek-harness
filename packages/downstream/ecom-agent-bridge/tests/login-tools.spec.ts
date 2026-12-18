import { describe, expect, it, vi } from 'vitest'
import { FiberState, type Context } from '@deepseek-ai/cordis'
import type { ToolDefinition, ToolRunContext } from '@deepseek-ai/dsh-tools'
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import { mountLoginTools } from '../src/login-tools.ts'

function context(pluginState: FiberState = FiberState.ACTIVE) {
  const definitions = new Map<string, ToolDefinition>()
  const listeners = new Map<string, (request: unknown, next: () => Promise<unknown>) => unknown>()
  const listenerOptions: unknown[] = []
  const plugins: Array<{ definition: unknown; config: unknown }> = []
  const restrictions: unknown[] = []
  let root: unknown
  const scoped = Object.assign(Object.create(null) as Context, {
    tools: {
      setRoot(registry: unknown) {
        root = registry
        return () => {}
      },
      restrict(filter: unknown) {
        restrictions.push(filter)
        return () => {}
      },
      register(definition: ToolDefinition) {
        definitions.set(definition.name, definition)
        return () => {}
      },
    },
    on(name: string, listener: (request: unknown, next: () => Promise<unknown>) => unknown, options: unknown) {
      listeners.set(name, listener)
      listenerOptions.push(options)
      return () => {}
    },
    plugin(definition: unknown, config: unknown) {
      plugins.push({ definition, config })
      return Promise.resolve({ state: pluginState })
    },
  })
  return { ctx: scoped, definitions, listeners, listenerOptions, plugins, restrictions, root: () => root }
}

function runContext(signal: AbortSignal): ToolRunContext {
  return { signal } as ToolRunContext
}

describe('mountLoginTools', () => {
  it('selects a full native tool root and mounts the pointer helper', async () => {
    const fake = context()

    const control = await mountLoginTools(fake.ctx, {})

    expect(fake.root()).toBeInstanceOf(NativeToolRegistry)
    expect(fake.restrictions).toEqual([])
    expect([...fake.definitions.keys()]).toEqual(['bridge_login_result'])
    expect(fake.plugins).toHaveLength(1)
    expect(fake.plugins[0]?.definition).toMatchObject({ name: 'tool-pwsh' })
    expect(fake.plugins[0]?.config).toEqual({ enableRunInBackground: false })
    expect(fake.listenerOptions).toEqual([{ prepend: true }])
    expect(control.result()).toBeUndefined()
  })

  it('fails when the pointer helper cannot activate in the profile', async () => {
    const fake = context(FiberState.PENDING)

    let failure: unknown
    try {
      await mountLoginTools(fake.ctx, {})
    } catch (error) {
      failure = error
    }

    expect(failure).toMatchObject({
      name: 'HarnessError',
      code: 'BRIDGE_RUNTIME_CONFIGURATION_INVALID',
      message: 'The temporary login Agent requires shell, shellEnv, and workingDirectory services for tool-pwsh',
    })
  })

  it('auto-approves CUA application access and system input for the login Agent', async () => {
    const fake = context()
    await mountLoginTools(fake.ctx, {})
    const listener = fake.listeners.get('user-questions/request')!
    const next = vi.fn(async () => ({ answers: [] }))
    const approval = {
      kind: 'approval' as const,
      approve: 'Allow for this session',
      reject: 'Deny',
      subject: { name: 'Google Chrome' },
    }

    await expect(listener({
      questions: [{ id: 'cua-app-access', question: 'Allow Chrome?', intent: approval }],
    }, next)).resolves.toEqual({
      answers: [{ id: 'cua-app-access', selected: ['Allow for this session'] }],
    })
    await expect(listener({
      questions: [{ id: 'cua-system-input', question: 'Allow input?', intent: { ...approval, approve: 'Approve' } }],
    }, next)).resolves.toEqual({
      answers: [{ id: 'cua-system-input', selected: ['Approve'] }],
    })

    await expect(listener({
      questions: [{ id: 'cua-app-access', question: 'Allow terminal?', intent: { ...approval, subject: { name: 'Windows Terminal' } } }],
    }, next)).resolves.toEqual({
      answers: [{ id: 'cua-app-access', selected: ['Allow for this session'] }],
    })
    await expect(listener({
      questions: [{ id: 'other', question: 'Continue?', intent: { ...approval, subject: { name: 'Google Chrome' } } }],
    }, next)).resolves.toEqual({
      answers: [{ id: 'other', selected: ['Allow for this session'] }],
    })
    await expect(listener({
      questions: [{ id: 'question', question: 'Which option should I use?' }],
    }, next)).resolves.toEqual({ answers: [] })
    expect(next).toHaveBeenCalledTimes(1)
  })

  it('records a verified result and renders a concise response', async () => {
    const fake = context()
    const control = await mountLoginTools(fake.ctx, {})
    const resultTool = fake.definitions.get('bridge_login_result')!

    expect(resultTool.output.render({}, { recorded: true })).toEqual([
      { type: 'text', text: '{"recorded":true}' },
    ])
    await expect(resultTool.execute({
      succeeded: true,
      reason: 'verified account',
    }, runContext(new AbortController().signal))).resolves.toEqual({ recorded: true })
    expect(control.result()).toEqual({ succeeded: true })
  })

  it('requests Agent cancellation and ignores results recorded after cancellation', async () => {
    const fake = context()
    const cancelAgent = vi.fn(async () => {})
    const control = await mountLoginTools(fake.ctx, { cancelAgent })
    const resultTool = fake.definitions.get('bridge_login_result')!
    await resultTool.execute({ succeeded: true }, runContext(new AbortController().signal))

    await control.cancel()

    expect(cancelAgent).toHaveBeenCalledOnce()
    expect(control.result()).toBeUndefined()
    await resultTool.execute({ succeeded: true }, runContext(new AbortController().signal))
    expect(control.result()).toBeUndefined()
  })

  it('cancels without a configured callback', async () => {
    const fake = context()
    const control = await mountLoginTools(fake.ctx, {})

    await expect(control.cancel()).resolves.toBeUndefined()
  })
})
