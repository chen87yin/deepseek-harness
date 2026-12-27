/** Shared Schedule task construction and structural backend boundary. */

import type { CollectionCategoryId, CollectionScheduleRecord, ShopId, ShopPlatformId, ShopRecord } from './types.ts'

/** Non-secret shop input embedded in one collection trigger prompt. */
export interface CollectionPromptShop {
  /** Stable shop identity. */
  readonly id: ShopId
  /** Supported platform identity. */
  readonly platformId: ShopPlatformId
  /** Categories requested for this shop. */
  readonly categories: readonly CollectionCategoryId[]
}

/** Inputs needed to build one collection trigger prompt. */
export interface CollectionPromptInput {
  /** Configured login skill name. */
  readonly loginSkillName: string
  /** Shops and categories to collect. */
  readonly shops: readonly CollectionPromptShop[]
}

/** Daily timing accepted by the Schedule backend. */
export interface CollectionScheduleTaskRequest {
  /** Stable task title. */
  readonly title: string
  /** Instruction delivered at each occurrence. */
  readonly prompt: string
  /** Authoritative daily local timing. */
  readonly timing: {
    readonly kind: 'daily'
    readonly daily: {
      readonly time: string
      readonly time_zone: string
    }
  }
  /** Create a fresh Session at every occurrence. */
  readonly target: { readonly kind: 'new' }
}

/** Update patch accepted by the structural Schedule backend. */
export interface CollectionSchedulePatch {
  readonly title?: string
  readonly prompt?: string
  readonly timing?: CollectionScheduleTaskRequest['timing']
  readonly active?: boolean
}

/** Minimal Schedule backend consumed by the shop service. */
export interface CollectionScheduleBackend {
  /**
   * Create one Schedule task.
   * @param request - task content and timing.
   * @returns the accepted task identity.
   */
  create(request: CollectionScheduleTaskRequest): Promise<{ readonly id: string }>
  /**
   * Update one Schedule task.
   * @param request - task identity and one update.
   */
  edit(request: {
    readonly id: string
    readonly action: 'update' | 'delete'
    readonly patch?: CollectionSchedulePatch
  }): Promise<unknown>
  /**
   * List Host Schedule tasks for orphan reconciliation.
   * @returns tasks with their identities and stored prompts.
   */
  list(): Promise<readonly { readonly id: string; readonly prompt?: string }[]>
}

/** Client request accepted when saving the shared collection schedule. */
export interface SaveCollectionScheduleRequest {
  /** Whether the shared schedule is enabled. */
  readonly enabled: boolean
  /** Locale-owned task title supplied by the Client. */
  readonly title: string
  /** Local wall-clock time in HH:mm form. */
  readonly time: string
  /** IANA time zone used by the schedule. */
  readonly timeZone: string
}

/**
 * Build a collection trigger prompt that names only the login skill and stable shop/category IDs.
 * @param input - login skill name and selected shops.
 * @returns the trigger instruction without passwords or login accounts.
 */
export function buildCollectionPrompt(input: CollectionPromptInput): string {
  return [
    'Run the configured multi-shop collection.',
    `Use the configured login skill "${input.loginSkillName}" once for every shop below and wait for it to report success.`,
    'After login succeeds, use the existing dsh-chrome platform query tools for each shop and the listed categories.',
    'Do not request, print, or substitute platform passwords.',
    `shops: ${JSON.stringify(input.shops.map(shop => ({
      shopId: shop.id,
      platformId: shop.platformId,
      categories: shop.categories,
    })))}`,
  ].join('\n')
}

/**
 * Build one daily Schedule task request for the enabled shops.
 * @param input - schedule time, login skill name, and enabled shops.
 * @returns a `new`-target daily task request.
 */
export function buildCollectionScheduleTaskRequest(input: {
  readonly title: string
  readonly time: string
  readonly timeZone: string
  readonly loginSkillName: string
  readonly shops: readonly CollectionPromptShop[]
  readonly scheduleKey?: string
}): CollectionScheduleTaskRequest {
  const prompt = buildCollectionPrompt({ loginSkillName: input.loginSkillName, shops: input.shops })
  return {
    title: input.title,
    prompt: input.scheduleKey === undefined ? prompt : `${prompt}\nscheduleKey: ${input.scheduleKey}`,
    timing: {
      kind: 'daily',
      daily: { time: `${input.time}:00`, time_zone: input.timeZone },
    },
    target: { kind: 'new' },
  }
}

/** Project enabled shops into prompt-only inputs. */
export function collectionPromptShops(shops: readonly ShopRecord[]): readonly CollectionPromptShop[] {
  return shops
    .filter(shop => shop.scheduledCollection)
    .map(shop => ({
      id: shop.id,
      platformId: shop.platformId,
      categories: shop.categories,
    }))
}

/** Non-secret shared schedule accepted for persistence. */
export type PersistedCollectionSchedule = CollectionScheduleRecord
