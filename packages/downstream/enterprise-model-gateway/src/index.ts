/** Materialize the enterprise model-gateway credential as a live pi-ai provider route. */
import { Context, Service } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { EnterpriseAccessGrant } from '@deepseek-ai/dsh-enterprise-account'
import type {} from '@deepseek-ai/dsh-llm'
import type { StreamChunk } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-settings'
import {
  fetchGatewayImageEdits,
  fetchGatewayImages,
  type GatewayImageInput,
  type GeneratedImage,
} from './media.ts'
import { fetchGatewayVideo, type GeneratedVideo } from './video.ts'
import {
  EnterpriseGatewayError,
  fetchEnterpriseGatewayCredentials,
  fetchEnterpriseModelCatalog,
} from './protocol.ts'
import type {
  EnterpriseCatalogModel,
  EnterpriseGatewayCredentials,
  EnterpriseModelCatalog,
} from './protocol.ts'

export { EnterpriseGatewayError } from './protocol.ts'
export type { GeneratedImage, GeneratedImageMediaType } from './media.ts'
export type { GeneratedVideo, GeneratedVideoMediaType } from './video.ts'
export type {
  EnterpriseCatalogModel,
  EnterpriseGatewayCredentials,
  EnterpriseGatewayErrorCode,
  EnterpriseModelCapabilities,
  EnterpriseModelCatalog,
  EnterpriseModelModality,
  EnterpriseModelReasoning,
  EnterpriseReasoningEffort,
} from './protocol.ts'

/** Credential reference that owns the account-specific model-gateway key. */
const MODEL_GATEWAY_CREDENTIAL_REF = credentialRef('ENTERPRISE_MODEL_GATEWAY_API_KEY')

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Enterprise model-gateway synchronization and diagnostic state. */
    enterpriseModelGateway: EnterpriseModelGateway
  }
}

/** Deployment settings for the enterprise model-gateway bridge. */
export interface Config {
  /** Enterprise API origin that serves bootstrap and platform model-catalog endpoints. */
  apiBaseUrl: string
  /** Settings entry id whose pi-ai provider profile is managed. */
  settingsNamespace?: string
  /** Stable pi-ai route key shown to session model selection. */
  providerId?: string
  /** Human-readable route label. */
  displayName?: string
  /** Refresh the bootstrap before the key reaches this remaining lifetime. */
  refreshLeadMs?: number
  /** Refresh the platform model catalog after this interval. */
  catalogRefreshIntervalMs?: number
  /** Retry delay after one retryable bootstrap renewal failure. */
  retryDelayMs?: number
  /** Deadline for each bootstrap or model-catalog request. */
  requestTimeoutMs?: number
  /** Deadline for one image-generation request, including result download. */
  generationTimeoutMs?: number
  /** Deadline for one video-generation task, including polling and result download. */
  videoGenerationTimeoutMs?: number
  /** Delay between asynchronous video-status requests. */
  videoPollIntervalMs?: number
}

const Config = Schema.object({
  apiBaseUrl: Schema.string().required(),
  settingsNamespace: Schema.string().default('llm-pi-ai'),
  providerId: Schema.string().default('enterprise-model-gateway'),
  displayName: Schema.string().default('Enterprise Model Gateway'),
  refreshLeadMs: Schema.number().step(1).min(0).default(60 * 60 * 1_000),
  catalogRefreshIntervalMs: Schema.number().step(1).min(60_000).max(24 * 60 * 60 * 1_000)
    .default(60 * 60 * 1_000),
  retryDelayMs: Schema.number().step(1).min(1).max(60 * 60 * 1_000).default(60_000),
  requestTimeoutMs: Schema.number().step(1).min(1).max(120_000).default(30_000),
  generationTimeoutMs: Schema.number().step(1).min(1).max(30 * 60 * 1_000).default(10 * 60 * 1_000),
  videoGenerationTimeoutMs: Schema.number().step(1).min(1).max(60 * 60 * 1_000).default(20 * 60 * 1_000),
  videoPollIntervalMs: Schema.number().step(1).min(100).max(60_000).default(2_000),
})

interface GatewayState {
  readonly baseUrl: string
  readonly refreshAt: number | null
  readonly catalogRefreshAt: number
  readonly expiresAt: number | null
  readonly configVersion: string
  readonly catalogVersion: string
  readonly automaticRefreshStopped: boolean
}

interface AuthAttempt {
  produced: boolean
  authBeforeOutput: boolean
}

interface AuthRetry {
  readonly turn: number
  readonly step: number
}

/** One image request after the platform catalog and gateway key are available. */
export interface GenerateImageRequest {
  readonly prompt: string
  readonly model?: string
  readonly size?: string
  readonly signal?: AbortSignal
}

/** One image-edit request after catalog model selection and conversation-image loading. */
export interface EditImageRequest {
  readonly prompt: string
  readonly images: readonly GatewayImageInput[]
  readonly model?: string
  readonly size?: string
  readonly signal?: AbortSignal
}

/** Generated image bytes and the exact catalog model that produced them. */
export interface GenerateImageResult {
  readonly model: string
  readonly images: readonly GeneratedImage[]
}

/** One video request after the platform catalog and gateway key are available. */
export interface GenerateVideoRequest {
  readonly prompt: string
  readonly model?: string
  readonly size?: string
  readonly seconds?: number
  readonly signal?: AbortSignal
}

/** Generated video bytes and the exact catalog model that produced them. */
export interface GenerateVideoResult {
  readonly model: string
  readonly video: GeneratedVideo
}

const MAX_TIMER_DELAY_MS = 2_147_483_647

type ChatCatalogModel = EnterpriseCatalogModel & {
  readonly selectableInChat: true
  readonly capabilities: EnterpriseCatalogModel['capabilities'] & { readonly chat: true }
  readonly contextWindow: number
  readonly maxOutputTokens: number
}

function isChatSelectable(model: EnterpriseCatalogModel): model is ChatCatalogModel {
  return model.selectableInChat && model.capabilities.chat
    && model.contextWindow !== undefined && model.maxOutputTokens !== undefined
}

function isPiAiInputModality(modality: EnterpriseCatalogModel['inputModalities'][number]): modality is 'text' | 'image' {
  return modality === 'text' || modality === 'image'
}

/**
 * Fetch and refresh the account's model-gateway endpoint, key, and catalog, then provide chat routes plus image and video generation.
 * Tokens and keys stay on the Host; the renderer receives only provider metadata through settings.
 */
export class EnterpriseModelGateway extends Service {
  static inject = ['agents', 'credentials', 'enterpriseAccount', 'llm', 'settings']
  static Config = Config

  private readonly apiBaseUrl: string
  private readonly settingsNamespace: string
  private readonly providerId: string
  private readonly displayName: string
  private readonly refreshLeadMs: number
  private readonly catalogRefreshIntervalMs: number
  private readonly retryDelayMs: number
  private readonly requestTimeoutMs: number
  private readonly generationTimeoutMs: number
  private readonly videoGenerationTimeoutMs: number
  private readonly videoPollIntervalMs: number
  private disposed = false
  private needsRefresh = false
  private nextAttemptAt = 0
  private retryUsed = false
  private state: GatewayState | undefined
  private catalog: EnterpriseModelCatalog | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private refreshing: Promise<void> | undefined
  private readonly authAttempts = new WeakMap<AbortSignal, AuthAttempt>()
  private readonly authRetries = new WeakMap<Agent, AuthRetry>()

  /**
   * @param ctx - Host scope with enterprise identity, settings, credentials, and LLM providers.
   * @param config - bootstrap endpoint and provider identity.
   */
  constructor(ctx: Context, config: Config) {
    super(ctx, 'enterpriseModelGateway')
    const resolved = Config(config) as Required<Config>
    this.apiBaseUrl = new URL(resolved.apiBaseUrl).origin
    this.settingsNamespace = resolved.settingsNamespace
    this.providerId = resolved.providerId
    this.displayName = resolved.displayName
    this.refreshLeadMs = resolved.refreshLeadMs
    this.catalogRefreshIntervalMs = resolved.catalogRefreshIntervalMs
    this.retryDelayMs = resolved.retryDelayMs
    this.requestTimeoutMs = resolved.requestTimeoutMs
    this.generationTimeoutMs = resolved.generationTimeoutMs
    this.videoGenerationTimeoutMs = resolved.videoGenerationTimeoutMs
    this.videoPollIntervalMs = resolved.videoPollIntervalMs

    ctx.effect(() => () => {
      this.disposed = true
      if (this.timer !== undefined) clearTimeout(this.timer)
      this.timer = undefined
    }, 'enterprise-model-gateway: lifetime')
    ctx.effect(() => ctx.on('enterprise-account/credentials-changed', () => {
      this.retryUsed = false
      if (this.state?.automaticRefreshStopped === true) this.state = undefined
      this.needsRefresh = true
      this.requestRefresh()
    }), 'enterprise-model-gateway: account credentials')
    ctx.effect(() => ctx.on('enterprise-account/signed-out', () => {
      void this.clear().catch((error: unknown) => { this.warn(error) })
    }), 'enterprise-model-gateway: sign-out')
    ctx.effect(() => ctx.on('enterprise-account/session-expired', () => {
      void this.clear().catch((error: unknown) => { this.warn(error) })
    }), 'enterprise-model-gateway: session expiry')
    ctx.effect(() => ctx.on('agent/request', async (_event, next) => {
      const request = await next()
      if (request.provider === this.providerId && this.shouldRefresh()) await this.refreshSafely()
      return request
    }), 'enterprise-model-gateway: request refresh')
    ctx.effect(() => ctx.on('llm/stream', (request, next) => request.provider === this.providerId
      ? this.observeAuth(next(), request.signal)
      : next()), 'enterprise-model-gateway: auth observation')
    ctx.effect(() => ctx.on('agent/request-error', async (payload, next) => {
      if (payload.provider !== this.providerId || payload.failure.code !== 'AUTH'
        || this.authAttempts.get(payload.signal)?.authBeforeOutput !== true) return next()
      const previous = this.authRetries.get(payload.agent)
      if (previous?.turn === payload.turn && previous.step === payload.step) return next()
      this.authRetries.set(payload.agent, { turn: payload.turn, step: payload.step })
      this.needsRefresh = true
      try {
        await this.refresh()
      } catch (error) {
        this.warn(error)
        return next()
      }
      return payload.signal.aborted ? next() : { kind: 'retry' }
    }), 'enterprise-model-gateway: auth retry')
    ctx.effect(() => ctx.on('agent/created', ({ agent }) => {
      this.reconcileAgentModel(agent, this.catalog)
    }), 'enterprise-model-gateway: model selection')
    ctx.effect(() => ctx.on('llm/adapters-updated', () => {
      this.reconcileLiveAgentModels(this.catalog)
    }), 'enterprise-model-gateway: late provider registration')

    queueMicrotask(() => { this.requestRefresh() })
  }

  /**
   * Refresh the gateway endpoint, key, and discovered model catalog.
   * Concurrent callers share one in-flight request.
   * @returns after credentials, the pi-ai provider route, and generation catalog are current.
   */
  refresh(): Promise<void> {
    if (this.disposed) return Promise.reject(new EnterpriseGatewayError('NETWORK', 'Model-gateway service is disposed'))
    if (this.refreshing !== undefined) return this.refreshing
    const task = this.performRefresh()
    this.refreshing = task
    void task.finally(() => {
      this.refreshing = undefined
    }).catch(() => {
      // The refresh caller owns the failure; this chain only releases single-flight state.
    })
    return task
  }

  /**
   * Read the complete validated platform catalog retained by the Host.
   * @returns the current catalog, including non-chat generation models, or undefined before the first success.
   */
  getCatalog(): EnterpriseModelCatalog | undefined {
    return this.catalog
  }

  /**
   * Generate images with one catalog model and the current account gateway key.
   * @param request - prompt, optional exact image model and provider size, and caller cancellation.
   * @returns the selected model and validated generated image bytes.
   * @throws EnterpriseGatewayError when no image model or gateway key is available, the gateway rejects the
   * request, or a refreshed key is rejected again.
   */
  async generateImage(request: GenerateImageRequest): Promise<GenerateImageResult> {
    const selected = await this.generationModel(request.signal, request.model, 'imageGeneration', 'image')
    const images = await this.withGatewayCredential('image generation', (apiKey, baseUrl) => fetchGatewayImages({
      baseUrl,
      apiKey,
      model: selected.id,
      prompt: request.prompt,
      ...(request.size === undefined ? {} : { size: request.size }),
      timeoutMs: this.generationTimeoutMs,
      ...(request.signal === undefined ? {} : { signal: request.signal }),
    }))
    return { model: selected.id, images }
  }

  /**
   * Edit one or more source images with a catalog image-generation model and the current gateway key.
   * @param request - prompt, source images, optional exact model and provider size, and caller cancellation.
   * @returns the selected model and validated edited image bytes.
   * @throws EnterpriseGatewayError when no image model or gateway key is available, the gateway rejects the
   * request, or a refreshed key is rejected again.
   */
  async editImage(request: EditImageRequest): Promise<GenerateImageResult> {
    const selected = await this.generationModel(request.signal, request.model, 'imageGeneration', 'image')
    const images = await this.withGatewayCredential('image editing', (apiKey, baseUrl) => fetchGatewayImageEdits({
      baseUrl,
      apiKey,
      model: selected.id,
      prompt: request.prompt,
      images: request.images,
      ...(request.size === undefined ? {} : { size: request.size }),
      timeoutMs: this.generationTimeoutMs,
      ...(request.signal === undefined ? {} : { signal: request.signal }),
    }))
    return { model: selected.id, images }
  }

  /**
   * Generate a video with one catalog model and the current account gateway key.
   * @param request - prompt, optional exact video model, provider size and duration, and caller cancellation.
   * @returns the selected model and the validated completed video.
   * @throws EnterpriseGatewayError when no video model or gateway key is available, the generation fails,
   * times out, or a refreshed key is rejected again.
   */
  async generateVideo(request: GenerateVideoRequest): Promise<GenerateVideoResult> {
    const selected = await this.generationModel(request.signal, request.model, 'videoGeneration', 'video')
    const video = await this.withGatewayCredential('video generation', (apiKey, baseUrl) => fetchGatewayVideo({
      baseUrl,
      apiKey,
      model: selected.id,
      prompt: request.prompt,
      ...(request.size === undefined ? {} : { size: request.size }),
      ...(request.seconds === undefined ? {} : { seconds: request.seconds }),
      timeoutMs: this.videoGenerationTimeoutMs,
      pollIntervalMs: this.videoPollIntervalMs,
      ...(request.signal === undefined ? {} : { signal: request.signal }),
    }))
    return { model: selected.id, video }
  }

  /**
   * Remove this plugin's provider route and account gateway credential.
   * @returns after both removals settle.
   */
  async clear(): Promise<void> {
    this.cancelTimer()
    this.state = undefined
    this.catalog = undefined
    await this.ctx.credentials.unset(MODEL_GATEWAY_CREDENTIAL_REF)
    await this.ctx.settings.mutate(this.settingsNamespace, [
      { op: 'unset', path: ['providers', this.providerId] },
    ])
  }

  private async performRefresh(): Promise<void> {
    try {
      let grant = await this.ctx.enterpriseAccount.resolveAccessTokenForOrigin(this.apiBaseUrl)
      if (grant === undefined) throw new EnterpriseGatewayError('NO_SESSION', 'No current enterprise session is available')
      let renewed = false
      let credentials: EnterpriseGatewayCredentials
      try {
        credentials = await this.fetchCredentials(grant)
      } catch (error) {
        if (error instanceof EnterpriseGatewayError && error.code === 'AUTH') {
          grant = await this.renewGrant()
          renewed = true
          credentials = await this.fetchCredentials(grant)
        } else {
          throw error
        }
      }
      let catalog: EnterpriseModelCatalog
      try {
        catalog = await this.fetchCatalog(grant.accessToken)
      } catch (error) {
        if (error instanceof EnterpriseGatewayError && error.code === 'AUTH' && !renewed) {
          grant = await this.renewGrant()
          catalog = await this.fetchCatalog(grant.accessToken)
        } else if (error instanceof EnterpriseGatewayError
          && error.code === 'CATALOG_UNAVAILABLE' && this.catalog !== undefined) {
          this.warn(error)
          catalog = this.catalog
        } else {
          throw error
        }
      }
      if (this.disposed) return
      await this.ctx.credentials.set(MODEL_GATEWAY_CREDENTIAL_REF, credentials.apiKey)
      await this.applyChatProjection(credentials, catalog)
      const previous = this.state
      const renewalWindowStarted = credentials.expiresAt !== null
        && credentials.expiresAt - Date.now() <= this.refreshLeadMs
      const repeatedExpiry = renewalWindowStarted && previous?.expiresAt === credentials.expiresAt
      const automaticRefreshStopped = credentials.expiresAt !== null && repeatedExpiry
      const refreshAt = automaticRefreshStopped || credentials.expiresAt === null
        ? null
        : credentials.expiresAt - this.refreshLeadMs
      this.catalog = catalog
      this.state = {
        baseUrl: credentials.baseUrl,
        refreshAt,
        catalogRefreshAt: Date.now() + this.catalogRefreshIntervalMs,
        expiresAt: credentials.expiresAt,
        configVersion: credentials.configVersion,
        catalogVersion: catalog.catalogVersion,
        automaticRefreshStopped,
      }
      this.reconcileLiveAgentModels(catalog)
      this.needsRefresh = false
      this.nextAttemptAt = 0
      this.retryUsed = false
      const catalogRefreshAt = Date.now() + this.catalogRefreshIntervalMs
      this.schedule(refreshAt === null ? catalogRefreshAt : Math.min(refreshAt, catalogRefreshAt))
      if (automaticRefreshStopped) {
        this.ctx.enterpriseAccount.setAccountNotice({
          kind: 'model-gateway-refresh-paused',
        })
        this.ctx.logger.warn('enterprise-model-gateway: automatic key renewal stopped because expiresAt did not advance')
      } else {
        this.ctx.enterpriseAccount.setAccountNotice(null)
      }
      if (previous !== undefined && previous.configVersion !== credentials.configVersion) {
        this.ctx.logger.info(
          `enterprise-model-gateway: credential configuration advanced from ${previous.configVersion} to ${credentials.configVersion}`,
        )
      }
      if (previous !== undefined && previous.catalogVersion !== catalog.catalogVersion) {
        this.ctx.logger.info(
          `enterprise-model-gateway: model catalog advanced from ${previous.catalogVersion} to ${catalog.catalogVersion}`,
        )
      }
    } catch (error) {
      if (error instanceof EnterpriseGatewayError && error.code === 'NO_SESSION') {
        await this.clear()
      } else if (error instanceof EnterpriseGatewayError && error.code === 'UPSTREAM' && !this.retryUsed) {
        this.retryUsed = true
        this.nextAttemptAt = Date.now() + this.retryDelayMs
        this.schedule(this.nextAttemptAt)
      } else {
        this.nextAttemptAt = 0
        this.cancelTimer()
      }
      throw error
    }
  }

  private async renewGrant(): Promise<EnterpriseAccessGrant> {
    const renewed = await this.ctx.enterpriseAccount.renewAccessTokenForOrigin(this.apiBaseUrl)
    if (renewed === undefined) throw new EnterpriseGatewayError('NO_SESSION', 'No current enterprise session is available')
    return renewed
  }

  private async generationModel(
    signal: AbortSignal | undefined,
    requested: string | undefined,
    capability: 'imageGeneration' | 'videoGeneration',
    kind: 'image' | 'video',
  ): Promise<EnterpriseCatalogModel> {
    signal?.throwIfAborted()
    if (this.catalog === undefined || this.state === undefined) await this.refresh()
    const catalog = this.catalog
    if (catalog === undefined) {
      throw new EnterpriseGatewayError('MEDIA_MODEL_UNAVAILABLE', 'The platform model catalog is unavailable')
    }
    const candidates = catalog.models.filter(model => model.capabilities[capability])
    if (candidates.length === 0) {
      throw new EnterpriseGatewayError(
        'MEDIA_MODEL_UNAVAILABLE',
        `No ${kind}-generation model is available in the platform catalog`,
      )
    }
    const selected = requested === undefined ? candidates[0] : candidates.find(model => model.id === requested)
    if (selected === undefined) {
      throw new EnterpriseGatewayError(
        'MEDIA_MODEL_UNAVAILABLE',
        `Model ${JSON.stringify(requested)} is not available for ${kind} generation`,
      )
    }
    return selected
  }

  private async withGatewayCredential<T>(
    operation: 'image generation' | 'image editing' | 'video generation',
    run: (apiKey: string, baseUrl: string) => Promise<T>,
  ): Promise<T> {
    let credential = await this.ctx.credentials.resolve(MODEL_GATEWAY_CREDENTIAL_REF)
    if (credential === undefined) {
      await this.refresh()
      credential = await this.ctx.credentials.resolve(MODEL_GATEWAY_CREDENTIAL_REF)
    }
    if (credential === undefined || this.state === undefined) {
      throw new EnterpriseGatewayError('GATEWAY_AUTH', `No model-gateway key is available for ${operation}`)
    }
    try {
      return await run(credential.value, this.state.baseUrl)
    } catch (error) {
      if (!(error instanceof EnterpriseGatewayError) || error.code !== 'GATEWAY_AUTH') throw error
      await this.refresh()
      const retry = await this.ctx.credentials.resolve(MODEL_GATEWAY_CREDENTIAL_REF)
      const retryState = Reflect.get(this, 'state') as GatewayState | undefined
      if (retry === undefined || retryState === undefined) {
        throw new EnterpriseGatewayError('GATEWAY_AUTH', `No model-gateway key is available for ${operation}`)
      }
      return run(retry.value, retryState.baseUrl)
    }
  }

  private async applyChatProjection(
    credentials: EnterpriseGatewayCredentials,
    catalog: EnterpriseModelCatalog,
  ): Promise<void> {
    const chatModels = catalog.models.filter(isChatSelectable)
    const models = chatModels.map(model => ({
      id: model.id,
      ...model.name === undefined ? {} : { name: model.name },
      contextWindow: model.contextWindow,
      maxTokens: model.maxOutputTokens,
      input: model.inputModalities.filter(isPiAiInputModality),
      reasoningEfforts: model.reasoning === undefined ? false as const : { ...model.reasoning.efforts },
    }))
    if (models.length === 0) {
      await this.ctx.settings.mutate(this.settingsNamespace, [
        { op: 'unset', path: ['providers', this.providerId] },
      ])
      return
    }
    const defaults = chatModels.map(model => model.reasoning?.defaultEffort)
    const defaultEffort = defaults.every(level => level !== undefined) && new Set(defaults).size === 1
      ? defaults[0]
      : undefined
    await this.ctx.settings.update(this.settingsNamespace, {
      providers: {
        [this.providerId]: {
          displayName: this.displayName,
          apiKeyEnv: MODEL_GATEWAY_CREDENTIAL_REF,
          api: 'openai-completions',
          baseURL: credentials.baseUrl,
          compat: { supportsDeveloperRole: false },
          models,
          ...defaultEffort === undefined ? {} : { reasoning: defaultEffort },
        },
      },
    })
  }

  private reconcileAgentModel(agent: Agent, catalog: EnterpriseModelCatalog | undefined): void {
    if (catalog === undefined) return
    const current = agent.model.current()
    const providers = this.ctx.llm.listProviders()
    if (current !== undefined && providers.some(provider => provider.id === current.provider)) return
    if (!providers.some(provider => provider.id === this.providerId)) return
    const models = catalog.models.filter(isChatSelectable)
    const selected = current === undefined ? undefined : models.find(model => model.id === current.model)
    const next = selected ?? models[0]
    if (next === undefined) return
    agent.model.select({ provider: this.providerId, model: next.id })
  }

  private reconcileLiveAgentModels(catalog: EnterpriseModelCatalog | undefined): void {
    for (const agent of this.ctx.agents.list()) {
      try {
        this.reconcileAgentModel(agent, catalog)
      } catch (error) {
        this.ctx.logger.warn(
          `enterprise-model-gateway: model selection repair failed for agent "${agent.id}"`,
          error,
        )
      }
    }
  }

  private requestRefresh(): void {
    void this.refresh().catch((error: unknown) => {
      if (!(error instanceof EnterpriseGatewayError && error.code === 'NO_SESSION')) this.warn(error)
    })
  }

  private async refreshSafely(): Promise<void> {
    try {
      await this.refresh()
    } catch (error) {
      this.warn(error)
    }
  }

  private shouldRefresh(): boolean {
    if (Date.now() < this.nextAttemptAt) return false
    if (this.state === undefined || this.needsRefresh) return true
    const now = Date.now()
    return (this.state.refreshAt !== null && now >= this.state.refreshAt)
      || now >= this.state.catalogRefreshAt
  }

  private schedule(target: number): void {
    this.cancelTimer()
    if (this.disposed) return
    const now = Date.now()
    const delay = Math.max(0, Math.min(MAX_TIMER_DELAY_MS, target - now))
    this.timer = setTimeout(() => {
      this.timer = undefined
      this.requestRefresh()
    }, delay)
    this.timer.unref()
  }

  private cancelTimer(): void {
    if (this.timer === undefined) return
    clearTimeout(this.timer)
    this.timer = undefined
  }

  private fetchCredentials(grant: EnterpriseAccessGrant) {
    return fetchEnterpriseGatewayCredentials({
      apiBaseUrl: this.apiBaseUrl,
      accessToken: grant.accessToken,
      expectedSubject: grant.userId,
      expectedTenant: grant.tenantId,
      timeoutMs: this.requestTimeoutMs,
    })
  }

  private fetchCatalog(accessToken: string) {
    return fetchEnterpriseModelCatalog({
      apiBaseUrl: this.apiBaseUrl,
      accessToken,
      timeoutMs: this.requestTimeoutMs,
    })
  }

  private async *observeAuth(stream: AsyncIterable<StreamChunk>, signal?: AbortSignal): AsyncIterable<StreamChunk> {
    const attempt = signal === undefined ? undefined : { produced: false, authBeforeOutput: false }
    if (signal !== undefined && attempt !== undefined) this.authAttempts.set(signal, attempt)
    for await (const chunk of stream) {
      if (chunk.type !== 'finish' && attempt !== undefined) attempt.produced = true
      if (chunk.type === 'finish' && chunk.reason.kind === 'error'
        && chunk.reason.failure.code === 'AUTH') {
        if (attempt !== undefined) attempt.authBeforeOutput = !attempt.produced
        this.needsRefresh = true
        this.requestRefresh()
      }
      yield chunk
    }
  }

  private warn(error: unknown): void {
    if (error instanceof EnterpriseGatewayError) {
      this.ctx.logger.warn(`enterprise-model-gateway: ${error.code}: ${error.message}`)
      return
    }
    this.ctx.logger.warn('enterprise-model-gateway: unexpected synchronization failure')
    this.ctx.logger.warn(error)
  }
}

export default EnterpriseModelGateway
