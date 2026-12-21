/** Observable catalog and run-history state for the report center. */

import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type {
  MerchantReport,
  MerchantReportJob,
  MerchantReportJobDetail,
  MerchantReportJobStatus,
  MerchantReportResult,
  MerchantReportSubmit,
  MerchantReportJobAccepted,
  MerchantShop,
} from '@deepseek-ai/dsh-merchant-report/types'

const DEFAULT_JOB_PAGE_SIZE = 10

/** Catalog loading state shown by the report page. */
export interface ReportCatalogSnapshot {
  readonly phase: 'loading' | 'ready' | 'error'
  readonly reports: readonly MerchantReport[]
  readonly error: string | null
}

/** Run-history loading state shown by the report page. */
export interface ReportJobsSnapshot {
  readonly phase: 'loading' | 'ready' | 'error'
  readonly records: readonly MerchantReportJob[]
  readonly total: number
  readonly pageNumber: number
  readonly pageSize: number
  readonly error: string | null
}

/** Shop catalog loading state shown by the generation form. */
export interface ReportShopsSnapshot {
  readonly phase: 'loading' | 'ready' | 'error'
  readonly records: readonly MerchantShop[]
  readonly error: string | null
}

type MerchantReportRemote = {
  listReports(): Promise<RemoteResult<MerchantReportResult<readonly MerchantReport[]>>>
  setReportSelected(id: string, selected: boolean): Promise<RemoteResult<MerchantReportResult<null>>>
  listShops(): Promise<RemoteResult<MerchantReportResult<readonly MerchantShop[]>>>
  submitJob(request: MerchantReportSubmit): Promise<RemoteResult<MerchantReportResult<MerchantReportJobAccepted>>>
  listJobs(request: {
    readonly status?: MerchantReportJobStatus
    readonly pageNumber?: number
    readonly pageSize?: number
  }): Promise<RemoteResult<MerchantReportResult<{
    readonly records: readonly MerchantReportJob[]
    readonly total: number
    readonly pageNumber: number
    readonly pageSize: number
  }>>>
  getJob(id: string): Promise<RemoteResult<MerchantReportResult<MerchantReportJobDetail>>>
}

/** One selected run's loaded detail or visible failure. */
export type ReportJobLoadResult =
  | { readonly ok: true; readonly job: MerchantReportJobDetail }
  | { readonly ok: false; readonly message: string }

/** Owns report catalog and run-history data from the generated Remote namespace. */
export class ReportCenterModel {
  /** Current report catalog. */
  readonly catalog = createSnapshotStore<ReportCatalogSnapshot>({
    phase: 'loading',
    reports: [],
    error: null,
  })

  /** Current run history page. */
  readonly jobs = createSnapshotStore<ReportJobsSnapshot>({
    phase: 'loading',
    records: [],
    total: 0,
    pageNumber: 1,
    pageSize: DEFAULT_JOB_PAGE_SIZE,
    error: null,
  })

  /** Current shop catalog. */
  readonly shops = createSnapshotStore<ReportShopsSnapshot>({
    phase: 'loading',
    records: [],
    error: null,
  })
  private catalogRequest = 0
  private jobsRequest = 0
  private shopsRequest = 0

  /** @param remote - generated merchant report Remote methods. */
  constructor(private readonly remote: MerchantReportRemote) {}

  /** Reload the report catalog while retaining the last successful rows on failure. */
  async refreshCatalog(): Promise<void> {
    const request = ++this.catalogRequest
    const current = this.catalog.getSnapshot()
    this.catalog.set({
      phase: current.phase === 'ready' ? 'ready' : 'loading',
      reports: current.reports,
      error: null,
    })
    const remote = await this.remote.listReports()
    if (request !== this.catalogRequest) return
    if (!remote.ok) {
      this.catalog.set({
        phase: current.reports.length === 0 ? 'error' : current.phase,
        reports: current.reports,
        error: remote.error.message,
      })
      return
    }
    const result = remote.value
    if (result.ok) {
      this.catalog.set({ phase: 'ready', reports: result.value, error: null })
      return
    }
    this.catalog.set({
      phase: current.reports.length === 0 ? 'error' : current.phase,
      reports: current.reports,
      error: result.message,
    })
  }

  /**
   * Change one tenant-shared report selection and refresh from the authoritative server response.
   * @param id - report identity.
   * @param selected - whether the report joins the tenant's used reports.
   * @returns whether the server accepted the selection.
   */
  async setReportSelected(id: string, selected: boolean): Promise<boolean> {
    const remote = await this.remote.setReportSelected(id, selected)
    if (!remote.ok) {
      const current = this.catalog.getSnapshot()
      this.catalog.set({
        ...current,
        error: remote.error.message,
      })
      return false
    }
    if (!remote.value.ok) {
      const current = this.catalog.getSnapshot()
      this.catalog.set({ ...current, error: remote.value.message })
      return false
    }
    await this.refreshCatalog()
    return true
  }

  /** Reload the enabled shops available to the current tenant. */
  async refreshShops(): Promise<void> {
    const request = ++this.shopsRequest
    const current = this.shops.getSnapshot()
    this.shops.set({ ...current, phase: current.phase === 'ready' ? 'ready' : 'loading', error: null })
    const remote = await this.remote.listShops()
    if (request !== this.shopsRequest) return
    if (!remote.ok) {
      this.shops.set({
        ...current,
        phase: current.records.length === 0 ? 'error' : current.phase,
        error: remote.error.message,
      })
      return
    }
    if (!remote.value.ok) {
      this.shops.set({
        ...current,
        phase: current.records.length === 0 ? 'error' : current.phase,
        error: remote.value.message,
      })
      return
    }
    this.shops.set({ phase: 'ready', records: remote.value.value, error: null })
  }

  /**
   * Submit one immediate report job and refresh run history on success.
   * @param request - stable report, shop, parameter, and idempotency values.
   * @returns accepted job identity or a visible failure.
   */
  async submitJob(request: MerchantReportSubmit): Promise<
    { readonly ok: true; readonly taskId: string } | { readonly ok: false; readonly message: string }
  > {
    const remote = await this.remote.submitJob(request)
    if (!remote.ok) return { ok: false, message: remote.error.message }
    if (!remote.value.ok) return { ok: false, message: remote.value.message }
    await this.refreshJobs({})
    return { ok: true, taskId: remote.value.value.taskId }
  }

  /**
   * Reload one page of run history.
   * @param request - optional status and page bounds.
   */
  async refreshJobs(request: {
    readonly status?: MerchantReportJobStatus
    readonly pageNumber?: number
    readonly pageSize?: number
  } = {}): Promise<void> {
    const query = ++this.jobsRequest
    const current = this.jobs.getSnapshot()
    this.jobs.set({
      ...current,
      phase: current.phase === 'ready' ? 'ready' : 'loading',
      error: null,
    })
    const remote = await this.remote.listJobs({
      ...request,
      pageSize: request.pageSize ?? DEFAULT_JOB_PAGE_SIZE,
    })
    if (query !== this.jobsRequest) return
    if (!remote.ok) {
      this.jobs.set({
        ...current,
        phase: current.records.length === 0 ? 'error' : current.phase,
        error: remote.error.message,
      })
      return
    }
    const result = remote.value
    if (result.ok) {
      this.jobs.set({ phase: 'ready', ...result.value, error: null })
      return
    }
    this.jobs.set({
      ...current,
      phase: current.records.length === 0 ? 'error' : current.phase,
      error: result.message,
    })
  }

  /**
   * Load one run's detail.
   * @param id - report job identity.
   * @returns the loaded detail or the visible Remote/backend failure.
   */
  async loadJob(id: string): Promise<ReportJobLoadResult> {
    const remote = await this.remote.getJob(id)
    if (!remote.ok) return { ok: false, message: remote.error.message }
    if (!remote.value.ok) return { ok: false, message: remote.value.message }
    return { ok: true, job: remote.value.value }
  }
}
