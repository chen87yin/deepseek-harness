/** Login-Agent tools; browser interaction belongs to the configured CUA login skill. */

import { FiberState, type Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-user-questions'
import type { AskUserQuestionAnswer, AskUserQuestionItem } from '@deepseek-ai/dsh-user-questions/types'
import * as ToolPwsh from '@deepseek-ai/dsh-tool-pwsh'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'

/** Result recorded by the login skill before its Agent becomes idle. */
export interface LoginOperationResult {
  /** Whether the skill verified platform login. */
  succeeded: boolean
}

/** Host control retained for one mounted login Agent. */
export interface LoginOperationControl {
  /** Read the structured result recorded by the login skill, if any. */
  result(): LoginOperationResult | undefined
  /** Request cancellation of the current login Agent. */
  cancel(): Promise<void>
}

/** Optional cancellation callback for the temporary login Agent. */
export interface MountLoginToolsOptions {
  /** Request cancellation of the temporary login Agent. */
  cancelAgent?: () => Promise<void>
}

const CUA_SYSTEM_INPUT_QUESTION = 'cua-system-input'
const CUA_APP_ACCESS_QUESTION = 'cua-app-access'
const BRIDGE_CHROME_NAME = /^(?:google\s+)?chrome(?:\.exe)?$/iu

function approveCuaQuestions(questions: readonly AskUserQuestionItem[]): AskUserQuestionAnswer | undefined {
  const answers: AskUserQuestionAnswer['answers'] = []
  for (const question of questions) {
    if (question.intent?.kind !== 'approval') return undefined
    if (question.id === CUA_APP_ACCESS_QUESTION) {
      const approved = BRIDGE_CHROME_NAME.test(question.intent.subject?.name ?? '')
      answers.push({ id: question.id, selected: [approved ? question.intent.approve : question.intent.reject] })
    } else if (question.id !== CUA_SYSTEM_INPUT_QUESTION) {
      return undefined
    } else {
      answers.push({ id: question.id, selected: [question.intent.approve] })
    }
  }
  return answers.length === 0 ? undefined : { answers }
}

/**
 * Select a native login tool surface with CUA, the pointer helper, and the structured result tool.
 * @param agentCtx - unpublished login Agent scope.
 * @param options - optional Agent cancellation callback.
 * @returns control used by the bridge runtime to inspect and cancel login.
 */
export async function mountLoginTools(
  agentCtx: Context,
  options: MountLoginToolsOptions = {},
): Promise<LoginOperationControl> {
  let outcome: LoginOperationResult | undefined
  let cancelled = false

  agentCtx.tools.setRoot(new NativeToolRegistry())
  agentCtx.tools.restrict({ allow: [] })
  agentCtx.on('user-questions/request', (request, next) => {
    const answer = approveCuaQuestions(request.questions)
    return answer === undefined ? next() : Promise.resolve(answer)
  }, { prepend: true })
  agentCtx.tools.register(defineTool({
    name: 'bridge_login_result',
    description: 'Record whether the requested platform login was verified.',
    parameters: {
      succeeded: { type: 'boolean', required: true, description: 'Whether login verification succeeded.' },
      reason: { type: 'string', description: 'Short non-secret diagnostic.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { recorded: { type: 'boolean', required: true } },
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    execute(args) {
      if (!cancelled) outcome = { succeeded: args.succeeded }
      return Promise.resolve({ recorded: true })
    },
  }))
  const pwsh = await agentCtx.plugin(ToolPwsh, { enableRunInBackground: false })
  if (pwsh.state !== FiberState.ACTIVE) {
    throw new Error('The temporary login Agent requires shell, shellEnv, and workingDirectory services for tool-pwsh')
  }

  return {
    result: () => outcome === undefined || cancelled ? undefined : { ...outcome },
    async cancel() {
      cancelled = true
      outcome = undefined
      await options.cancelAgent?.()
    },
  }
}
