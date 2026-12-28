/** Runtime provider for the independent platform login skill. */

import { readFile } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import {
  BUNDLED_SKILL_RANK,
  type SkillCandidate,
  type SkillDefinition,
  type SkillProvider,
} from '@deepseek-ai/dsh-skill'
import { parse as parseYaml } from 'yaml'

const PROVIDER_NAME = 'platform-login'
const SKILL_DIRECTORY = fileURLToPath(new URL('../assets/platform-login/', import.meta.url))
const SKILL_FILE_URL = new URL('../assets/platform-login/SKILL.md', import.meta.url)
const RESOURCE_BASE = { kind: 'directory', path: SKILL_DIRECTORY } as const
const INVOCATION = { modelInvocable: true, userInvocable: true } as const
const DESCRIPTION = 'Open or reuse Google Chrome and sign in to the platform data backends required by a query, using accounts stored in multi-shop settings. Use when a platform data tool reports BROWSER_TARGET_REQUIRED or LOGIN_REQUIRED, or when the user explicitly asks to sign in to platform backends.'
const PACKAGED_INSTALL_PROVIDER = 'chrome-platform-install'
const PACKAGED_INSTALL_SKILL = 'dsh-chrome-platform-install'
const PACKAGED_INSTALL_ROOT_ENV = 'DSH_CHROME_PLATFORM_SKILL_ROOT'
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

interface ParsedPackagedSkill {
  readonly description: string
  readonly content: string
}

function parsePackagedSkill(raw: string, path: string): ParsedPackagedSkill {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw)
  if (frontmatter?.[1] === undefined) {
    throw new Error(`platform-login: packaged installation skill ${path} has no YAML frontmatter`)
  }
  let metadata: unknown
  try {
    metadata = parseYaml(frontmatter[1])
  } catch (error) {
    throw new Error(`platform-login: packaged installation skill ${path} has invalid YAML frontmatter`, { cause: error })
  }
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) {
    throw new Error(`platform-login: packaged installation skill ${path} frontmatter must be an object`)
  }
  const fields = metadata as Record<string, unknown>
  if (fields.name !== PACKAGED_INSTALL_SKILL) {
    throw new Error(`platform-login: packaged installation skill ${path} has an unexpected name`)
  }
  if (typeof fields.description !== 'string' || fields.description.trim().length === 0) {
    throw new Error(`platform-login: packaged installation skill ${path} has no description`)
  }
  return {
    description: fields.description.trim(),
    content: raw.slice(frontmatter[0].length).trim(),
  }
}

function createPackagedInstallProvider(skillRoot: string): SkillProvider {
  const directory = join(skillRoot, PACKAGED_INSTALL_SKILL)
  const path = join(directory, 'SKILL.md')
  const resourceBase = { kind: 'directory', path: directory } as const
  async function read(options: { readonly signal?: AbortSignal | undefined }): Promise<ParsedPackagedSkill> {
    return parsePackagedSkill(
      await readFile(path, { encoding: 'utf8', signal: options.signal }),
      path,
    )
  }
  return {
    name: PACKAGED_INSTALL_PROVIDER,
    async list(options): Promise<SkillCandidate[]> {
      const parsed = await read(options)
      return [{
        name: PACKAGED_INSTALL_SKILL,
        description: parsed.description,
        invocation: INVOCATION,
        provider: PACKAGED_INSTALL_PROVIDER,
        source: 'bundled',
        resourceBase,
        rank: BUNDLED_SKILL_RANK,
        locator: path,
      }]
    },
    async get(_candidate, options): Promise<SkillDefinition> {
      const parsed = await read(options)
      return {
        name: PACKAGED_INSTALL_SKILL,
        description: parsed.description,
        invocation: INVOCATION,
        provider: PACKAGED_INSTALL_PROVIDER,
        source: 'bundled',
        resourceBase,
        content: parsed.content,
      }
    },
  }
}

/** Cordis plugin name. */
export const name = 'platform-login'
/** Service required by the packaged skill provider. */
export const inject = ['skills']

/**
 * Register the immutable `platform-login` skill provider and, when a packaged
 * Desktop resource root is present, its Chrome Platform installation skill.
 * @param ctx - Context carrying the skill registry.
 */
export function apply(ctx: Context): void {
  ctx.skills.registerProvider(() => provider)
  const packagedSkillRoot = process.env[PACKAGED_INSTALL_ROOT_ENV]?.trim()
  if (packagedSkillRoot === undefined || packagedSkillRoot.length === 0) return
  if (!isAbsolute(packagedSkillRoot)) {
    throw new Error(`platform-login: ${PACKAGED_INSTALL_ROOT_ENV} must be an absolute directory`)
  }
  const resolvedRoot = resolve(packagedSkillRoot)
  ctx.skills.registerProvider(() => createPackagedInstallProvider(resolvedRoot))
}

/** Remove the filesystem skill frontmatter before exposing the model instructions. */
function stripFrontmatter(raw: string): string {
  return raw.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u, '').trim()
}
