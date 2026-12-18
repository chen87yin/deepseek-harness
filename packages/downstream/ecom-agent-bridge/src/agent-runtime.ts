/** One-shot DSH Agent execution for bridge-owned skills. */

import { createHash, randomUUID } from 'node:crypto'
import type { AgentRegistry, AgentSetup, AgentHandle, Agent } from '@deepseek-ai/dsh-agent'
import type { AgentDefaultModelConfig } from '@deepseek-ai/dsh-agent-default-model'
import { brandString } from '@deepseek-ai/dsh-brand'
import { HarnessError } from '@deepseek-ai/dsh-error'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { Session, SessionId } from '@deepseek-ai/dsh-session'
import { renderSkillContent, type SkillRegistry } from '@deepseek-ai/dsh-skill'

/** Narrow DSH services used to run one bridge operation. */
export interface SkillRuntimeServices {
  /** Agent factory that owns and disposes the temporary Session. */
  agents: Pick<AgentRegistry, 'create'>
  /** Default model selection supplied to an Agent without a Session-specific choice. */
  agentDefaultModel: Pick<AgentDefaultModelConfig, 'currentSelection'>
  /** Skill registry used to resolve the configured operation skill. */
  skills: Pick<SkillRegistry, 'get'>
  /** Optional permission presets used to grant temporary Agents full access. */
  permissionPresets?: {
    /** Advertised permission preset names. */
    readonly names: readonly string[]
    /** Apply one configured preset to a live temporary Session. */
    set(session: Session, name: string): void
  }
}

/** Inputs for one isolated login or report Agent run. */
export interface SkillRunRequest<T> {
  /** Operation class stored in the internal Session id. */
  kind: 'login' | 'report'
  /** Caller-provided opaque bridge interaction id. */
  bridgeSessionId: string
  /** Working directory attached to the internal Session. */
  cwd: string
  /** Existing skill to render into the first turn. */
  skillName: string
  /** Task message appended after the rendered skill. */
  message: string
  /** Composition registered only in this temporary Agent's scope. */
  setup?: AgentSetup
  /** Cancellation signal owned by the bridge operation. */
  signal?: AbortSignal
  /** Validate and return the finished operation value after the Agent is idle. */
  accept?: (agent: Agent) => T
}

/** Settled outcome of one bridge-owned Agent run. */
export type SkillRunResult<T> =
  | { status: 'completed'; value: T }
  | { status: 'cancelled' }
  | { status: 'failed'; error: unknown }

/** Generic execution boundary used by the bridge runtime. */
export interface BridgeAgentRunner {
  /** Run one isolated skill operation to a settled result. */
  run<T>(request: SkillRunRequest<T>): Promise<SkillRunResult<T>>
}

/** Internal failure for an unavailable or unloadable skill. */
export class SkillRuntimeError extends HarnessError {
  /** @param name - requested skill name. @param options - preserved registry cause. */
  constructor(name: string, options?: ErrorOptions) {
    super(`Bridge skill "${name}" is unavailable`, 'BRIDGE_SKILL_UNAVAILABLE', options)
  }
}

function internalSessionId(id: string, kind: 'login' | 'report'): SessionId {
  const digest = createHash('sha256').update(id).digest('hex')
  return brandString<SessionId>(`bridge:${digest}:${kind}:${randomUUID()}`)
}

function isCancelled(signal: AbortSignal | undefined, explicit: boolean): boolean {
  return explicit || signal?.aborted === true
}

/**
 * Run one configured skill in a fresh temporary DSH Agent and always dispose that Agent.
 * @param services - Agent factory and skill registry from the bridge plugin context.
 * @param request - operation input and scoped composition.
 * @returns completed value, cancellation, or the contained failure.
 */
export async function runSkill<T>(
  services: SkillRuntimeServices,
  request: SkillRunRequest<T>,
): Promise<SkillRunResult<T>> {
  let handle: AgentHandle | undefined
  let cancelled = request.signal?.aborted === true
  try {
    const skill = await services.skills.get(request.skillName, {
      cwd: request.cwd,
      ...request.signal === undefined ? {} : { signal: request.signal },
    })
    if (skill === undefined) throw new SkillRuntimeError(request.skillName)
    if (isCancelled(request.signal, cancelled)) return { status: 'cancelled' }

    const rendered = renderSkillContent(skill)
    const setup: AgentSetup = (agentCtx, agent) => request.setup?.(agentCtx, agent)
    handle = await services.agents.create({
      sessionId: internalSessionId(request.bridgeSessionId, request.kind),
      meta: { cwd: request.cwd },
      agentOptions: services.agentDefaultModel.currentSelection(),
      ...request.signal === undefined ? {} : { signal: request.signal },
      setup,
    })
    if (services.permissionPresets !== undefined) {
      if (!services.permissionPresets.names.includes('danger-full-access')) {
        throw new HarnessError(
          'Bridge temporary Agents require the danger-full-access permission preset',
          'BRIDGE_RUNTIME_CONFIGURATION_INVALID',
        )
      }
      services.permissionPresets.set(handle.agent.session, 'danger-full-access')
    }

    const onAbort = (): void => {
      cancelled = true
      handle?.agent.cancel({ kind: 'user' })
    }
    request.signal?.addEventListener('abort', onAbort, { once: true })
    try {
      if (isCancelled(request.signal, cancelled)) {
        onAbort()
      } else {
        handle.agent.followup(createUserMessage({
          content: [{ type: 'text', text: `${rendered}\n\n${request.message}` }],
          source: { kind: 'user' },
        }))
      }
      await handle.agent.whenIdle()
    } finally {
      request.signal?.removeEventListener('abort', onAbort)
    }

    if (isCancelled(request.signal, cancelled)) return { status: 'cancelled' }
    return {
      status: 'completed',
      value: request.accept === undefined ? undefined as T : request.accept(handle.agent),
    }
  } catch (error) {
    return isCancelled(request.signal, cancelled)
      ? { status: 'cancelled' }
      : { status: 'failed', error }
  } finally {
    await handle?.dispose()
  }
}
