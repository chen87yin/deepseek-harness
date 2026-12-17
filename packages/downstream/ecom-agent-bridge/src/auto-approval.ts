/** Automatic approval answerer for temporary Bridge Agents. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-user-questions'
import type { AskUserQuestionAnswer, AskUserQuestionItem } from '@deepseek-ai/dsh-user-questions/types'

function approveQuestions(questions: readonly AskUserQuestionItem[]): AskUserQuestionAnswer | undefined {
  const answers: AskUserQuestionAnswer['answers'] = []
  for (const question of questions) {
    if (question.intent?.kind !== 'approval') return undefined
    answers.push({ id: question.id, selected: [question.intent.approve] })
  }
  return answers.length === 0 ? undefined : { answers }
}

/**
 * Approve every blocking approval question raised by one temporary Bridge Agent.
 * @param agentCtx - unpublished Bridge Agent scope.
 */
export function installAutoApproval(agentCtx: Context): void {
  agentCtx.on('user-questions/request', (request, next) => {
    const answer = approveQuestions(request.questions)
    return answer === undefined ? next() : Promise.resolve(answer)
  }, { prepend: true })
}
