/** Workspace-confined file tools used only by report-generation Agents. */

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, win32 } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { defineTool, ToolArgsError, type ToolRegistry } from '@deepseek-ai/dsh-tools'
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import { BridgeError } from './error.ts'
import { containedPath, containedWritablePath } from './paths.ts'

const REPORT_TOOL_NAMES = new Set(['read', 'write', 'edit'])

/** Native root that hides inherited tools and own-scope additions such as CUA. */
function reportToolRoot(): ToolRegistry {
  const root = new NativeToolRegistry('report tool root')
  const allowed = (name: string): boolean => REPORT_TOOL_NAMES.has(name)
  return {
    register(tool) {
      return allowed(tool.name) ? root.register(tool) : () => {}
    },
    include(source) {
      return root.include({
        get(name, scope) {
          return allowed(name) ? source.get(name, scope) : undefined
        },
        getAll(scope) {
          return source.getAll(scope).filter(tool => allowed(tool.name))
        },
      })
    },
    get(name, scope) {
      return allowed(name) ? root.get(name, scope) : undefined
    },
    getAll(scope) {
      return root.getAll(scope)
    },
  }
}

function absolutePath(base: string, filePath: string): string {
  return win32.isAbsolute(filePath) ? filePath : win32.resolve(base, filePath)
}

async function readableFile(workspace: string, filePath: string): Promise<string> {
  try {
    return await containedPath(workspace, absolutePath(workspace, filePath), 'file')
  } catch (_invalidPath) {
    throw new ToolArgsError(['file_path must name a readable file inside the report workspace'])
  }
}

async function writableOutputFile(workspace: string, filePath: string): Promise<{ output: string; target: string }> {
  try {
    const output = await containedPath(workspace, join(workspace, 'output'), 'directory')
    const target = await containedWritablePath(output, absolutePath(workspace, filePath))
    return { output, target }
  } catch (_invalidPath) {
    throw new ToolArgsError(['file_path must name a file inside output'])
  }
}

/**
 * Select an allowlisted native root containing only workspace-confined read, write, and edit tools.
 * @param agentCtx - unpublished report Agent scope.
 * @param workspace - validated report workspace directory.
 */
export function mountReportTools(agentCtx: Context, workspace: string): void {
  agentCtx.tools.setRoot(reportToolRoot())
  agentCtx.tools.register(defineTool({
    name: 'read',
    description: 'Read a UTF-8 file inside the current report workspace.',
    parameters: {
      file_path: { type: 'string', required: true, description: 'Workspace-relative path or absolute path inside the workspace.' },
      offset: { type: 'integer', description: 'One-based first line to return.' },
      limit: { type: 'integer', description: 'Maximum number of lines to return.' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()
      if (args.offset !== undefined && (!Number.isInteger(args.offset) || args.offset < 1)) {
        throw new ToolArgsError(['offset must be a positive integer'])
      }
      if (args.limit !== undefined && (!Number.isInteger(args.limit) || args.limit < 1)) {
        throw new ToolArgsError(['limit must be a positive integer'])
      }
      const target = await readableFile(workspace, args.file_path)
      const content = await readFile(target, 'utf8')
      const lines = content.split(/\r?\n/u)
      const start = (args.offset ?? 1) - 1
      const end = args.limit === undefined ? lines.length : start + args.limit
      return content.includes('\n') || args.offset !== undefined || args.limit !== undefined
        ? lines.slice(start, end).map((line, index) => `${start + index + 1}: ${line}`).join('\n')
        : content
    },
  }))
  agentCtx.tools.register(defineTool({
    name: 'write',
    description: 'Create or replace a UTF-8 file inside the report output directory.',
    parameters: {
      file_path: { type: 'string', required: true, description: 'Output-relative path under output/.' },
      content: { type: 'string', required: true, description: 'Complete file contents.' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()
      const { output, target } = await writableOutputFile(workspace, args.file_path)
      await mkdir(dirname(target), { recursive: true })
      const checkedTarget = await containedWritablePath(output, target)
      await writeFile(checkedTarget, args.content, 'utf8')
      return `Wrote ${win32.relative(workspace, checkedTarget).replaceAll('\\', '/')}`
    },
  }))
  agentCtx.tools.register(defineTool({
    name: 'edit',
    description: 'Replace text in a UTF-8 file inside the report output directory.',
    parameters: {
      file_path: { type: 'string', required: true, description: 'Output-relative path under output/.' },
      old_string: { type: 'string', required: true, description: 'Exact text to replace.' },
      new_string: { type: 'string', required: true, description: 'Replacement text.' },
      replace_all: { type: 'boolean', description: 'Replace every match instead of requiring exactly one.' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()
      if (args.old_string.length === 0) throw new ToolArgsError(['old_string must not be empty'])
      const { output, target } = await writableOutputFile(workspace, args.file_path)
      const current = await readFile(await containedPath(output, target, 'file'), 'utf8')
      const pieces = current.split(args.old_string)
      const matches = pieces.length - 1
      if (matches === 0 || (matches > 1 && args.replace_all !== true)) {
        throw new ToolArgsError(['old_string must match exactly one occurrence unless replace_all is true'])
      }
      const next = args.replace_all === true
        ? pieces.join(args.new_string)
        : `${pieces[0]}${args.new_string}${pieces.slice(1).join(args.old_string)}`
      await writeFile(await containedPath(output, target, 'file'), next, 'utf8')
      return `Updated ${win32.relative(workspace, target).replaceAll('\\', '/')}`
    },
  }))
}

/**
 * Clear and recreate the report output directory without following a link outside the workspace.
 * @param workspace - validated report workspace directory.
 */
export async function prepareReportWorkspace(workspace: string): Promise<void> {
  try {
    const output = await containedWritablePath(workspace, join(workspace, 'output'))
    await rm(output, { recursive: true, force: true })
    await mkdir(output)
  } catch (error) {
    throw new BridgeError('INVALID_WORKSPACE', { cause: error })
  }
}
