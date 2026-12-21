/** Host merchant report service over the enterprise-authenticated HTTP API. */

import { basename } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-enterprise-account'
import { MerchantReportApi } from './client.ts'
import { registerMerchantReportTools } from './tools.ts'
import type {
  MerchantReport,
  MerchantReportArtifactMaterialization,
  MerchantReportArtifactMaterializeRequest,
  MerchantReportJobAccepted,
  MerchantReportJobDetail,
  MerchantReportJobListRequest,
  MerchantReportJobPage,
  MerchantReportResult,
  MerchantReportSubmit,
  MerchantShop,
} from './types.ts'

/** Deployment settings for the merchant report service. */
export interface Config {
  /** Absolute report API base URL, normally ending in `/api/v1`. */
  readonly apiBaseUrl: string
  /** Per-request timeout in milliseconds. */
  readonly requestTimeoutMs?: number
  /** Extra origins allowed for artifact downloads; the report API origin is always allowed. */
  readonly artifactOrigins?: string[]
  /** Maximum artifact body size accepted from a download response. */
  readonly maxArtifactBytes?: number
  /** Lifetime of a model-prepared report request before it must be prepared again. */
  readonly preparedRequestTtlMs?: number
  /** Maximum number of unexpired model-prepared report requests retained by this service. */
  readonly maxPreparedRequests?: number
}

const Config = Schema.object({
  apiBaseUrl: Schema.string().required(),
  requestTimeoutMs: Schema.number().min(1).max(120_000).default(30_000),
  artifactOrigins: Schema.array(Schema.string()).default([]),
  maxArtifactBytes: Schema.number().min(1).max(500_000_000).default(52_428_800),
  preparedRequestTtlMs: Schema.number().step(1).min(30_000).max(3_600_000).default(600_000),
  maxPreparedRequests: Schema.number().step(1).min(1).max(1_000).default(200),
})

interface ReportSessions {
  get(id: MerchantReportArtifactMaterializeRequest['sessionId']): object | undefined
}

interface ReportWorkingDirectory {
  get(session: object): string
}

interface ReportSandboxPolicy {
  readonly mode: 'read-only' | 'workspace-write' | 'danger-full-access'
  readonly workspaceRoot: string
  readonly additionalWritableRoots?: readonly string[]
  readonly sessionId?: string
}

interface ReportSandboxPolicies {
  resolve(request: { readonly session: object }): ReportSandboxPolicy
}

interface ReportFsTarget {
  readonly displayPath: string
}

interface ReportFileSystem {
  resolve(path: string, options?: { readonly cwd?: string }): Promise<ReportFsTarget>
  contains(parent: ReportFsTarget, child: ReportFsTarget): boolean
  stat(target: ReportFsTarget): Promise<unknown>
  writeBytes(
    target: ReportFsTarget,
    data: Uint8Array,
    expected?: undefined,
    signal?: AbortSignal,
    sandboxPolicy?: ReportSandboxPolicy,
  ): Promise<unknown>
  processPath(target: ReportFsTarget): string
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Merchant report operations for the authenticated tenant. */
    merchantReport: MerchantReportService
  }
}

/** Host merchant report capability exposed to the Client through generated Remote methods. */
export class MerchantReportService extends TypertRemoteService {
  static inject = ['enterpriseAccount', 'tools']
  static Config = Config
  private readonly api: MerchantReportApi

  /**
   * @param ctx - Host context with the enterprise account service.
   * @param config - report endpoint and timeout.
   */
  constructor(ctx: Context, config: Config) {
    super(ctx, 'merchantReport')
    const resolved = Config(config) as Required<Config>
    this.api = new MerchantReportApi({
      baseUrl: resolved.apiBaseUrl,
      requestTimeoutMs: resolved.requestTimeoutMs,
      artifactOrigins: resolved.artifactOrigins,
      maxArtifactBytes: resolved.maxArtifactBytes,
      access: {
        resolve: async origin => await this.resolveToken(origin, false),
        renew: async origin => await this.resolveToken(origin, true),
      },
    })
    this.ctx.effect(() => registerMerchantReportTools(this.ctx, this, {
      preparedRequestTtlMs: resolved.preparedRequestTtlMs,
      maxPreparedRequests: resolved.maxPreparedRequests,
    }), 'merchant-report: model tools')
  }

  /**
   * Load all enabled report samples and tenant selection state.
   * @returns the validated report catalog or a typed failure.
   */
  @Remote
  async listReports(): Promise<MerchantReportResult<readonly MerchantReport[]>> {
    return await this.api.listReports()
  }

  /**
   * Select or unselect one report for the tenant.
   * @param id - report identity.
   * @param selected - whether the report is enabled for the tenant.
   * @returns the accepted selection represented by `null`, or a typed failure.
   */
  @Remote
  async setReportSelected(id: string, selected: boolean): Promise<MerchantReportResult<null>> {
    return await this.api.setReportSelected(id, selected)
  }

  /**
   * Load the current tenant's enabled shops.
   * @returns the validated shop catalog or a typed failure.
   */
  @Remote
  async listShops(): Promise<MerchantReportResult<readonly MerchantShop[]>> {
    return await this.api.listShops()
  }

  /**
   * Submit one immediate report job.
   * @param request - stable report, shop, parameter, and idempotency values.
   * @returns the accepted job identity and initial state, or a typed failure.
   */
  @Remote
  async submitJob(request: MerchantReportSubmit): Promise<MerchantReportResult<MerchantReportJobAccepted>> {
    return await this.api.submitJob(request)
  }

  /**
   * Load one page of report jobs.
   * @param request - optional status and page bounds.
   * @returns the validated job page or a typed failure.
   */
  @Remote
  async listJobs(request: MerchantReportJobListRequest): Promise<MerchantReportResult<MerchantReportJobPage>> {
    return await this.api.listJobs(request)
  }

  /**
   * Load one report job with frozen parameters and available artifacts.
   * @param id - report job identity.
   * @returns the validated job detail or a typed failure.
   */
  @Remote
  async getJob(id: string): Promise<MerchantReportResult<MerchantReportJobDetail>> {
    return await this.api.getJob(id)
  }

  /**
   * Save one downloaded artifact under the Session's local report directory.
   * @param request - target Session, report job, artifact type, and file name.
   * @returns the local path that a conversation file reference can cite.
   */
  @Remote({ resources: { session: (request: MerchantReportArtifactMaterializeRequest) => request.sessionId } })
  async materializeArtifact(
    request: MerchantReportArtifactMaterializeRequest,
  ): Promise<MerchantReportResult<MerchantReportArtifactMaterialization>> {
    const sessions = this.ctx.get('sessions') as ReportSessions | undefined
    const workingDirectory = this.ctx.get('workingDirectory') as ReportWorkingDirectory | undefined
    const fs = this.ctx.get('fs') as ReportFileSystem | undefined
    const sandboxPolicy = this.ctx.get('sandboxPolicy') as ReportSandboxPolicies | undefined
    if (sessions === undefined || workingDirectory === undefined || fs === undefined) {
      return artifactMaterializeFailure('报表产物落地服务不可用')
    }
    const session = sessions.get(request.sessionId)
    if (session === undefined) return artifactMaterializeFailure('当前对话不可用')
    const job = await this.api.getJob(request.jobId)
    if (!job.ok) return job
    const artifact = job.value.artifacts.find(item =>
      item.type === request.artifactType && item.fileName === request.fileName)
    if (artifact === undefined) return artifactMaterializeFailure('找不到需要加入对话的报表产物')
    let directory: string
    try {
      directory = workingDirectory.get(session)
    } catch {
      return artifactMaterializeFailure('无法定位当前对话的工作目录')
    }
    try {
      const workspace = await fs.resolve(directory)
      const target = await availableArtifactTarget(fs, directory, artifactFileName(request.fileName))
      if (!fs.contains(workspace, target)) return artifactMaterializeFailure('报表产物路径无效')
      const downloaded = await this.api.downloadArtifact(artifact.downloadUrl)
      if (!downloaded.ok) return downloaded
      await fs.writeBytes(
        target,
        downloaded.value,
        undefined,
        undefined,
        sandboxPolicy?.resolve({ session }),
      )
      return { ok: true, value: { path: fs.processPath(target) } }
    } catch (error) {
      console.warn('[merchant-report] artifact materialization failed', error)
      if (typeof error === 'object' && error !== null && 'code' in error
        && error.code === 'FS_SANDBOX_DENIED') {
        return artifactMaterializeFailure('当前对话不允许写入报表产物，请切换为可写模式后重试')
      }
      return artifactMaterializeFailure('无法将报表添加到对话')
    }
  }

  private async resolveToken(origin: string, renew: boolean): Promise<{ accessToken: string } | undefined> {
    const account = this.ctx.enterpriseAccount
    const grant = renew
      ? await account.renewAccessTokenForOrigin(origin)
      : await account.resolveAccessTokenForOrigin(origin)
    return grant === undefined ? undefined : { accessToken: grant.accessToken }
  }
}

function artifactFileName(value: string): string {
  const name = basename(value)
  return name === '' || name === '.' || name === '..' ? 'report-artifact' : name
}

async function availableArtifactTarget(
  fs: ReportFileSystem,
  directory: string,
  fileName: string,
): Promise<ReportFsTarget> {
  const dot = fileName.lastIndexOf('.')
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName
  const extension = dot > 0 ? fileName.slice(dot) : ''
  for (let index = 0; index < 1_000; index++) {
    const name = index === 0 ? fileName : `${stem}-${String(index)}${extension}`
    const target = await fs.resolve(`.dsh/reports/${name}`, { cwd: directory })
    if (await fs.stat(target) === undefined) return target
  }
  throw /* plain-error: Exhausting 1,000 deterministic candidates is an unexpected invariant failure. */ new Error(
    'merchant-report: could not allocate a report artifact file name',
  )
}

function artifactMaterializeFailure(message: string): MerchantReportResult<never> {
  return { ok: false, code: 'merchant-report/artifact-materialize', message }
}

export default MerchantReportService
