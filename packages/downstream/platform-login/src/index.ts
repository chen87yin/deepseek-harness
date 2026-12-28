/** Runtime provider for the independent platform login skill. */

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import {
  BUNDLED_SKILL_RANK,
  type SkillCandidate,
  type SkillDefinition,
  type SkillProvider,
} from '@deepseek-ai/dsh-skill'

const PROVIDER_NAME = 'platform-login'
const SKILL_DIRECTORY = fileURLToPath(new URL('../assets/platform-login/', import.meta.url))
const SKILL_FILE_URL = new URL('../assets/platform-login/SKILL.md', import.meta.url)
const RESOURCE_BASE = { kind: 'directory', path: SKILL_DIRECTORY } as const
const INVOCATION = { modelInvocable: true, userInvocable: true } as const
const DESCRIPTION = 'Open or reuse Google Chrome and sign in to the platform data backends required by a query, using accounts stored in multi-shop settings. Use when a platform data tool reports BROWSER_TARGET_REQUIRED or LOGIN_REQUIRED, or when the user explicitly asks to sign in to platform backends.'
const CANDIDATE: SkillCandidate = {
  name: PROVIDER_NAME,
  description: DESCRIPTION,
  invocation: INVOCATION,
  provider: PROVIDER_NAME,
  source: 'bundled',
  resourceBase: RESOURCE_BASE,
  rank: BUNDLED_SKILL_RANK,
  locator: SKILL_FILE_URL,
}

const provider: SkillProvider = {
  name: PROVIDER_NAME,
  list: () => Promise.resolve([CANDIDATE]),
  async get(_candidate): Promise<SkillDefinition> {
    return {
      name: CANDIDATE.name,
      description: CANDIDATE.description,
      invocation: CANDIDATE.invocation,
      provider: CANDIDATE.provider,
      source: CANDIDATE.source,
      resourceBase: RESOURCE_BASE,
      content: stripFrontmatter(await readFile(SKILL_FILE_URL, 'utf8')),
    }
  },
}

/** Cordis plugin name. */
export const name = 'platform-login'
/** Service required by the packaged skill provider. */
export const inject = ['skills']

/**
 * Register the immutable `platform-login` skill provider.
 * @param ctx - Context carrying the skill registry.
 */
export function apply(ctx: Context): void {
  ctx.skills.registerProvider(() => provider)
}

/** Remove the filesystem skill frontmatter before exposing the model instructions. */
function stripFrontmatter(raw: string): string {
  return raw.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u, '').trim()
}
