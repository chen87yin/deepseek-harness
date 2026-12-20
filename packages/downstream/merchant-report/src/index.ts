/** Host merchant report service over the enterprise-authenticated HTTP API. */

import { basename } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-enterprise-account'
import { MerchantReportApi } from './client.ts'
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
}

const Config = Schema.object({
  apiBaseUrl: Schema.string().required(),
  requestTimeoutMs: Schema.number().min(1).max(120_000).default(30_000),
})

interface ReportAgent {
  readonly session: object
}

interface ReportAgents {
  get(id: MerchantReportArtifactMaterializeRequest['sessionId']): ReportAgent | undefined
}

interface ReportWorkingDirectory {
  ensure(agent: ReportAgent): Promise<string>
}

interface ReportFsTarget {
  readonly displayPath: string
}

interface ReportFileSystem {
  resolve(path: string, options?: { readonly cwd?: string }): Promise<ReportFsTarget>
  contains(parent: ReportFsTarget, child: ReportFsTarget): boolean
  writeBytes(target: ReportFsTarget, data: Uint8Array): Promise<unknown>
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
  static inject = ['enterpriseAccount', 'agents', 'workingDirectory', 'fs']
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
      access: {
        resolve: async origin => await this.resolveToken(origin, false),
        renew: async origin => await this.resolveToken(origin, true),
      },
    })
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
    const agents = this.ctx.get('agents') as ReportAgents | undefined
    const workingDirectory = this.ctx.get('workingDirectory') as ReportWorkingDirectory | undefined
    const fs = this.ctx.get('fs') as ReportFileSystem | undefined
    if (agents === undefined || workingDirectory === undefined || fs === undefined) {
      return artifactMaterializeFailure('报表产物落地服务不可用')
    }
    const agent = agents.get(request.sessionId)
    if (agent === undefined) return artifactMaterializeFailure('当前对话不可用')
    const job = await this.api.getJob(request.jobId)
    if (!job.ok) return job
    const artifact = job.value.artifacts.find(item =>
      item.type === request.artifactType && item.fileName === request.fileName)
    if (artifact === undefined) return artifactMaterializeFailure('找不到需要加入对话的报表产物')
    let directory: string
    try {
      directory = await workingDirectory.ensure(agent)
    } catch {
      return artifactMaterializeFailure('无法定位当前对话的工作目录')
    }
    try {
      const workspace = await fs.resolve(directory)
      const name = artifactFileName(request.fileName)
      const target = await fs.resolve(`.dsh/reports/${name}`, { cwd: directory })
      if (!fs.contains(workspace, target)) return artifactMaterializeFailure('报表产物路径无效')
      const downloaded = await this.api.downloadArtifact(artifact.downloadUrl)
      if (!downloaded.ok) return downloaded
      await fs.writeBytes(target, downloaded.value)
      return { ok: true, value: { path: fs.processPath(target) } }
    } catch {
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

function artifactMaterializeFailure(message: string): MerchantReportResult<never> {
  return { ok: false, code: 'merchant-report/artifact-materialize', message }
}

export default MerchantReportService
