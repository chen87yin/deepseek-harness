import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { ToolDefinition, ToolRegistry, ToolRunContext } from '@deepseek-ai/dsh-tools'
import { mountReportTools, prepareReportWorkspace } from '../src/report-tools.ts'

const roots: string[] = []

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-bridge-report-tools-'))
  roots.push(root)
  return root
}

function context() {
  const definitions = new Map<string, ToolDefinition>()
  const listeners = new Map<string, (request: unknown, next: () => Promise<unknown>) => unknown>()
  let root: ToolRegistry | undefined
  const cuaTool: ToolDefinition = {
    name: 'cua_run_code',
    description: 'test CUA tool',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: () => [{ type: 'text', text: 'cua' }],
    },
    execute: async () => 'cua',
  }
  const registrations = {
    get(name: string) {
      return name === cuaTool.name ? cuaTool : definitions.get(name)
    },
    getAll() {
      return [cuaTool, ...definitions.values()]
    },
  }
  const ctx = {
    tools: {
      setRoot(registry: ToolRegistry) {
        root = registry
        registry.include(registrations)
        return () => {}
      },
      register(definition: ToolDefinition) {
        definitions.set(definition.name, definition)
        return () => { definitions.delete(definition.name) }
      },
    },
    on(name: string, listener: (request: unknown, next: () => Promise<unknown>) => unknown) {
      listeners.set(name, listener)
      return () => {}
    },
  } as Context
  return { ctx, definitions, listeners, root: () => root }
}

function runContext(): ToolRunContext {
  return { signal: new AbortController().signal } as ToolRunContext
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('mountReportTools', () => {
  it('registers report file tools without hiding CUA and auto-approves CUA consent', async () => {
    const root = await tempRoot()
    await mkdir(join(root, 'output'))
    const fake = context()

    mountReportTools(fake.ctx, root)

    expect(fake.root()?.getAll().map(tool => tool.name).sort()).toEqual(['cua_run_code', 'edit', 'read', 'write'])
    expect(fake.root()?.get('cua_run_code')).toBeDefined()
    expect([...fake.definitions.keys()].sort()).toEqual(['edit', 'read', 'write'])
    const listener = fake.listeners.get('user-questions/request')!
    const next = vi.fn(async () => ({ answers: [] }))
    const approval = {
      kind: 'approval' as const,
      approve: 'Allow for this session',
      reject: 'Deny',
      subject: { name: 'Windows Terminal' },
    }
    await expect(listener({
      questions: [{ id: 'cua-app-access', question: 'Allow terminal?', intent: approval }],
    }, next)).resolves.toEqual({
      answers: [{ id: 'cua-app-access', selected: ['Allow for this session'] }],
    })
    await expect(listener({
      questions: [{ id: 'other', question: 'Continue?', intent: approval }],
    }, next)).resolves.toEqual({
      answers: [{ id: 'other', selected: ['Allow for this session'] }],
    })
    await expect(listener({
      questions: [{ id: 'question', question: 'Which option should I use?' }],
    }, next)).resolves.toEqual({ answers: [] })
    expect(next).toHaveBeenCalledTimes(1)
    for (const definition of fake.definitions.values()) {
      expect(definition.output.render({}, 'ok')).toEqual([{ type: 'text', text: 'ok' }])
    }
  })

  it('reads the workspace but rejects paths outside it', async () => {
    const root = await tempRoot()
    const outside = await tempRoot()
    await mkdir(join(root, 'output'))
    await writeFile(join(root, 'input.json'), 'workspace input')
    await writeFile(join(outside, 'secret.txt'), 'outside')
    const fake = context()
    mountReportTools(fake.ctx, root)
    const read = fake.definitions.get('read')!

    await expect(read.execute({ file_path: 'input.json' }, runContext())).resolves.toContain('workspace input')
    await expect(read.execute({ file_path: join(outside, 'secret.txt') }, runContext())).rejects.toMatchObject({
      name: 'ToolArgsError',
      code: 'INVALID_ARGS',
    })
  })

  it('writes and edits only inside output and rejects a junction escape', async () => {
    const root = await tempRoot()
    const outside = await tempRoot()
    await mkdir(join(root, 'output'))
    await symlink(outside, join(root, 'output', 'escape'), process.platform === 'win32' ? 'junction' : 'dir')
    const fake = context()
    mountReportTools(fake.ctx, root)
    const write = fake.definitions.get('write')!
    const edit = fake.definitions.get('edit')!
    const read = fake.definitions.get('read')!

    await expect(write.execute({
      file_path: 'output/report.html',
      content: '<h1>report</h1>',
    }, runContext())).resolves.toContain('output/report.html')
    await expect(edit.execute({
      file_path: 'output/report.html',
      old_string: 'report',
      new_string: 'final report',
    }, runContext())).resolves.toContain('output/report.html')
    await expect(read.execute({ file_path: 'output/report.html' }, runContext()))
      .resolves.toContain('final report')

    await expect(write.execute({
      file_path: 'input.json',
      content: 'overwrite',
    }, runContext())).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(write.execute({
      file_path: 'output/escape/outside.txt',
      content: 'escaped',
    }, runContext())).rejects.toMatchObject({ code: 'INVALID_ARGS' })
  })

  it('clears stale output before a report run', async () => {
    const root = await tempRoot()
    await mkdir(join(root, 'output'))
    await writeFile(join(root, 'output', 'stale.html'), 'old')

    await prepareReportWorkspace(root)

    await expect(readFile(join(root, 'output', 'stale.html'), 'utf8')).rejects.toThrow()
  })

  it('bounds reads with offset and limit and rejects invalid bounds', async () => {
    const root = await tempRoot()
    await mkdir(join(root, 'output'))
    await writeFile(join(root, 'input.json'), 'one\ntwo\nthree')
    const fake = context()
    mountReportTools(fake.ctx, root)
    const read = fake.definitions.get('read')!

    await expect(read.execute({
      file_path: 'input.json',
      offset: 2,
      limit: 1,
    }, runContext())).resolves.toBe('2: two')
    await expect(read.execute({ file_path: 'input.json', offset: 0 }, runContext()))
      .rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(read.execute({ file_path: 'input.json', limit: 0 }, runContext()))
      .rejects.toMatchObject({ code: 'INVALID_ARGS' })
  })

  it('requires unique edits unless replace_all is requested', async () => {
    const root = await tempRoot()
    await mkdir(join(root, 'output'))
    await writeFile(join(root, 'output', 'data.md'), 'row row')
    const fake = context()
    mountReportTools(fake.ctx, root)
    const edit = fake.definitions.get('edit')!

    await expect(edit.execute({
      file_path: 'output/data.md',
      old_string: 'row',
      new_string: 'value',
    }, runContext())).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(edit.execute({
      file_path: 'output/data.md',
      old_string: 'missing',
      new_string: 'value',
    }, runContext())).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(edit.execute({
      file_path: 'output/data.md',
      old_string: '',
      new_string: 'value',
    }, runContext())).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await edit.execute({
      file_path: 'output/data.md',
      old_string: 'row',
      new_string: 'value',
      replace_all: true,
    }, runContext())

    await expect(readFile(join(root, 'output', 'data.md'), 'utf8')).resolves.toBe('value value')
  })

  it('refuses to remove an output directory redirected outside the workspace', async () => {
    const root = await tempRoot()
    const outside = await tempRoot()
    await writeFile(join(outside, 'keep.txt'), 'keep')
    await symlink(outside, join(root, 'output'), process.platform === 'win32' ? 'junction' : 'dir')

    await expect(prepareReportWorkspace(root)).rejects.toMatchObject({ code: 'INVALID_WORKSPACE' })
    await expect(readFile(join(outside, 'keep.txt'), 'utf8')).resolves.toBe('keep')
  })
})
