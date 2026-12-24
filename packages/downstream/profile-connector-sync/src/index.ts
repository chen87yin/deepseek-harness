/** Synchronize enabled official connector bundles between the paired Web and Desktop profiles. */
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  readProfileManifest,
  type ProfileManifest,
  type ProfilePnpmInvocation,
} from '@deepseek-ai/dsh-app-boot'
import { writeFileAtomic, withFileLock } from '@deepseek-ai/dsh-atomic-write'
import { CONNECTOR_BUNDLES } from '@deepseek-ai/dsh-official-bundles'
import { runProfilePnpm } from '@deepseek-ai/dsh-plugin-manager/operations'

/** Options for synchronizing one Web or Desktop profile from its paired profile. */
export interface ProfileConnectorSyncOptions {
  /** Harness home whose `profiles/web` and `profiles/desktop` directories are paired. */
  readonly home: string
  /** Current profile name. Other names are ignored. */
  readonly profile: string
  /** Current profile directory. */
  readonly profileDir: string
  /** Running installation manifest used to validate installed bundles. */
  readonly installAnchor: string
  /** Caller directory used to resolve package-manager paths. */
  readonly cwd: string
  /** Application-owned package manager for packaged launches; omitted uses the PATH pnpm. */
  readonly packageManager?: ProfilePnpmInvocation
  /** Captured package-manager output bound, in bytes. */
  readonly outputBytes?: number
  /** Bound on waiting for another profile writer. */
  readonly lockWaitMs?: number
  /** Diagnostic sink; omitted writes warnings through `console.warn`. */
  readonly warn?: (message: string, detail?: unknown) => void
}

/** One official connector to install into the current profile. */
export interface ConnectorInstall {
  /** Package name of the connector bundle. */
  readonly name: string
  /** Package-manager spec copied from the paired profile. */
  readonly spec: string
}

/** Additive changes needed to match the paired profile's enabled connectors. */
export interface ConnectorSyncPlan {
  /** Official connector packages installed by the paired profile but absent from this one. */
  readonly installs: readonly ConnectorInstall[]
  /** Installed connector bundles that the paired profile enables and this one does not. */
  readonly enable: readonly string[]
}

/** Settlement of one paired profile synchronization. */
export interface ProfileConnectorSyncResult {
  /** Whether package dependencies or enabled bundles changed. */
  readonly changed: boolean
  /** Official connectors installed during this synchronization. */
  readonly installed: readonly string[]
}

const PAIRED_PROFILE: Readonly<Record<string, string>> = {
  web: 'desktop',
  desktop: 'web',
}
const DEFAULT_OUTPUT_BYTES = 64 * 1024
const DEFAULT_LOCK_WAIT_MS = 120_000
const LOCAL_PACKAGE = /^(file|link):(.*)$/su
const DIRECT_PACKAGE = /^(?:https?:|git\+|github:|gitlab:|bitbucket:|ssh:|npm:)/u
const EMPTY_PLAN: ConnectorSyncPlan = { installs: [], enable: [] }

interface ConnectorManifest {
  readonly dependencies: Readonly<Record<string, string>>
  readonly bundles: readonly string[]
}

function connectorManifest(value: unknown): ConnectorManifest | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const dependencies = record.dependencies
  if (dependencies !== undefined && (typeof dependencies !== 'object' || dependencies === null || Array.isArray(dependencies))) {
    return undefined
  }
  const dsh = record.dsh
  const profile = typeof dsh === 'object' && dsh !== null && !Array.isArray(dsh)
    ? (dsh as Record<string, unknown>).profile
    : undefined
  const bundles = typeof profile === 'object' && profile !== null && !Array.isArray(profile)
    ? (profile as Record<string, unknown>).bundles
    : undefined
  if (bundles !== undefined && (!Array.isArray(bundles) || !bundles.every(bundle => typeof bundle === 'string'))) {
    return undefined
  }
  const entries = (dependencies ?? {}) as Record<string, unknown>
  if (!Object.values(entries).every(range => typeof range === 'string')) return undefined
  return {
    dependencies: entries as Record<string, string>,
    bundles: bundles === undefined ? [] : bundles,
  }
}

function connectorSpec(name: string, recorded: string, siblingDir: string): string {
  const local = LOCAL_PACKAGE.exec(recorded)
  if (local !== null) {
    const path = (local[2] as string).replace(/^~(?=$|[\\/])/u, () => homedir())
    return `${local[1] as string}:${resolve(siblingDir, path)}`
  }
  return DIRECT_PACKAGE.test(recorded) ? recorded : `${name}@${recorded}`
}

function warningSink(options: ProfileConnectorSyncOptions): (message: string, detail?: unknown) => void {
  return options.warn ?? ((message, detail) => {
    if (detail === undefined) console.warn(message)
    else console.warn(message, detail)
  })
}

/**
 * Compute the additive connector changes the current profile needs from its paired profile.
 * @param profile - current profile name; only `web` and `desktop` participate.
 * @param current - current profile manifest.
 * @param sibling - paired profile manifest.
 * @param siblingDir - absolute paired profile directory used to resolve local package paths.
 * @returns missing installs and installed bundles that need enabling.
 */
export function planConnectorSync(
  profile: string,
  current: unknown,
  sibling: unknown,
  siblingDir: string,
): ConnectorSyncPlan {
  if (!Object.hasOwn(PAIRED_PROFILE, profile)) return EMPTY_PLAN
  const currentManifest = connectorManifest(current)
  const siblingManifest = connectorManifest(sibling)
  if (currentManifest === undefined || siblingManifest === undefined) return EMPTY_PLAN
  const siblingBundles = new Set(siblingManifest.bundles)
  const desired = CONNECTOR_BUNDLES.filter(name => siblingBundles.has(name)
    && typeof siblingManifest.dependencies[name] === 'string')
  if (desired.length === 0) return EMPTY_PLAN
  const currentBundles = new Set(currentManifest.bundles)
  return {
    installs: desired
      .filter(name => !Object.hasOwn(currentManifest.dependencies, name))
      .map(name => ({ name, spec: connectorSpec(name, siblingManifest.dependencies[name] as string, siblingDir) })),
    enable: desired.filter(name => Object.hasOwn(currentManifest.dependencies, name) && !currentBundles.has(name)),
  }
}

/**
 * Copy the enabled official connectors of the paired profile into the current one before profile composition.
 * Existing dependencies are enabled; missing ones are installed with the paired profile's recorded spec.
 * The operation is additive: it never disables or removes a connector in either profile.
 * @param options - paired profile locations and package-manager invocation.
 * @returns whether the current profile changed and which connectors were installed.
 */
export async function syncConnectorProfiles(
  options: ProfileConnectorSyncOptions,
): Promise<ProfileConnectorSyncResult> {
  const siblingName = PAIRED_PROFILE[options.profile]
  if (siblingName === undefined) return { changed: false, installed: [] }
  const siblingDir = join(options.home, 'profiles', siblingName)
  if (!existsSync(join(siblingDir, 'package.json'))) return { changed: false, installed: [] }
  const manifestPath = join(options.profileDir, 'package.json')
  if (!existsSync(manifestPath)) return { changed: false, installed: [] }
  const warn = warningSink(options)
  let sibling: ProfileManifest
  try {
    sibling = readProfileManifest('dsh', siblingDir)
  } catch (error) {
    warn(`profile-connector-sync: could not read the paired ${siblingName} profile`, error)
    return { changed: false, installed: [] }
  }
  return withFileLock(manifestPath, async () => {
    const current = readProfileManifest('dsh', options.profileDir)
    const plan = planConnectorSync(options.profile, current, sibling, siblingDir)
    if (plan.installs.length === 0 && plan.enable.length === 0) return { changed: false, installed: [] }
    if (plan.installs.length > 0) {
      const specs = plan.installs.map(item => item.spec)
      const exact = specs.every(spec => !LOCAL_PACKAGE.test(spec))
      const args = ['add', ...specs, ...exact ? ['--save-exact'] : []]
      const packageManager = options.packageManager
      const result = await runProfilePnpm({
        profile: options.profile,
        dir: options.profileDir,
        installAnchor: options.installAnchor,
        cwd: options.cwd,
        home: options.home,
      }, args, {
        ...packageManager === undefined ? {} : {
          command: packageManager.command,
          args: packageManager.args,
          env: packageManager.env,
        },
        execution: 'service',
        outputBytes: options.outputBytes ?? DEFAULT_OUTPUT_BYTES,
        activateNewBundles: true,
      })
      if (result.exitCode !== 0) {
        warn(`profile-connector-sync: pnpm add failed for the ${options.profile} profile; connectors were not synchronized`)
        return { changed: false, installed: [] }
      }
    }
    const after = readProfileManifest('dsh', options.profileDir)
    const bundles = after.dsh?.profile?.bundles ?? []
    const dependencies = after.dependencies ?? {}
    const enable = plan.enable.filter(name => Object.hasOwn(dependencies, name) && !bundles.includes(name))
    if (enable.length > 0) {
      const next: ProfileManifest = {
        ...after,
        dsh: {
          ...after.dsh,
          profile: {
            ...after.dsh?.profile,
            bundles: [...bundles, ...enable],
          },
        },
      }
      await writeFileAtomic(manifestPath, `${JSON.stringify(next, undefined, 2)}\n`, { mode: 0o600 })
    }
    return {
      changed: plan.installs.length > 0 || enable.length > 0,
      installed: plan.installs.map(item => item.name),
    }
  }, { waitMs: options.lockWaitMs ?? DEFAULT_LOCK_WAIT_MS })
}
