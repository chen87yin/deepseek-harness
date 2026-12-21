import { describe, expect, it, vi } from 'vitest'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type { MerchantReportJobPage, MerchantReportResult } from '@deepseek-ai/dsh-merchant-report/types'
import { ReportCenterModel } from '../src/client/report-center-model.ts'

const initialReport = {
  id: 'report-1',
  name: '周报',
  parameterSchema: { type: 'object' },
  sortOrder: 10,
  selected: false,
} as const

function remote() {
  return {
    listReports: vi.fn(async () => ({
      ok: true as const,
      value: { ok: true as const, value: [{ ...initialReport, selected: true }] },
    })),
    setReportSelected: vi.fn(async (): Promise<RemoteResult<MerchantReportResult<null>>> => ({
      ok: true as const,
      value: { ok: true as const, value: null },
    })),
    listShops: vi.fn(async () => ({
      ok: true as const,
      value: { ok: true as const, value: [] },
    })),
    submitJob: vi.fn(async () => ({
      ok: true as const,
      value: {
        ok: true as const,
        value: { taskId: 'job-1', status: 'QUEUED' as const, createdAt: '2026-12-09T10:00:00Z' },
      },
    })),
    listJobs: vi.fn(async (): Promise<RemoteResult<MerchantReportResult<MerchantReportJobPage>>> => ({
      ok: true as const,
      value: { ok: true as const, value: { records: [], total: 0, pageNumber: 1, pageSize: 20 } },
    })),
    getJob: vi.fn(async () => ({
      ok: true as const,
      value: { ok: false as const, code: 'B0492', message: '任务不存在' },
    })),
  }
}

describe('report center model', () => {
  it('requests the first run page with the compact page size', async () => {
    const service = remote()
    service.listJobs.mockResolvedValueOnce({
      ok: true,
      value: {
        ok: true,
        value: { records: [], total: 0, pageNumber: 1, pageSize: 10 },
      },
    })
    const model = new ReportCenterModel(service)

    await model.refreshJobs()

    expect(service.listJobs).toHaveBeenCalledWith({ pageSize: 10 })
    expect(model.jobs.getSnapshot()).toMatchObject({ pageNumber: 1, pageSize: 10 })
  })

  it('refreshes the server catalog after a successful shared selection change', async () => {
    const service = remote()
    const model = new ReportCenterModel(service)
    await model.refreshCatalog()

    await expect(model.setReportSelected('report-1', true)).resolves.toBe(true)
    expect(service.setReportSelected).toHaveBeenCalledWith('report-1', true)
    expect(service.listReports).toHaveBeenCalledTimes(2)
    expect(model.catalog.getSnapshot().reports[0]?.selected).toBe(true)
  })

  it('keeps the last server state and reports a failed selection change', async () => {
    const service = remote()
    service.setReportSelected.mockResolvedValueOnce({
      ok: true,
      value: { ok: false, code: 'B0487', message: '报表任务已停用' },
    })
    const model = new ReportCenterModel(service)
    await model.refreshCatalog()
    const before = model.catalog.getSnapshot().reports

    await expect(model.setReportSelected('report-1', true)).resolves.toBe(false)
    expect(model.catalog.getSnapshot()).toMatchObject({
      reports: before,
      error: '报表任务已停用',
    })
    expect(service.listReports).toHaveBeenCalledOnce()
  })

  it('returns the visible failure when one run detail cannot load', async () => {
    const model = new ReportCenterModel(remote())

    await expect(model.loadJob('missing')).resolves.toEqual({ ok: false, message: '任务不存在' })
  })

  it('ignores an older run page that resolves after the latest filter', async () => {
    const service = remote()
    const stale = Promise.withResolvers<Awaited<ReturnType<typeof service.listJobs>>>()
    service.listJobs.mockReturnValueOnce(stale.promise)
    service.listJobs.mockResolvedValueOnce({
      ok: true,
      value: {
        ok: true,
        value: {
          records: [{
            id: 'job-2',
            reportId: 'report-1',
            reportName: '周报',
            status: 'SUCCEEDED',
            createdAt: '2026-12-09T11:00:00Z',
          }],
          total: 1,
          pageNumber: 1,
          pageSize: 20,
        },
      },
    })
    const model = new ReportCenterModel(service)

    const olderRequest = model.refreshJobs({ status: 'FAILED' })
    const latestRequest = model.refreshJobs({ status: 'SUCCEEDED' })
    await latestRequest
    stale.resolve({
      ok: true,
      value: {
        ok: true,
        value: {
          records: [{
            id: 'job-1',
            reportId: 'report-1',
            reportName: '周报',
            status: 'FAILED',
            createdAt: '2026-12-09T10:00:00Z',
          }],
          total: 1,
          pageNumber: 1,
          pageSize: 20,
        },
      },
    })
    await olderRequest

    expect(model.jobs.getSnapshot().records.map(job => job.status)).toEqual(['SUCCEEDED'])
  })

  it('keeps an established empty run page visible while another filter loads', async () => {
    const service = remote()
    const pending = Promise.withResolvers<Awaited<ReturnType<typeof service.listJobs>>>()
    const model = new ReportCenterModel(service)
    await model.refreshJobs({})
    expect(model.jobs.getSnapshot().phase).toBe('ready')
    service.listJobs.mockReturnValueOnce(pending.promise)

    const refreshing = model.refreshJobs({ status: 'RUNNING' })
    expect(model.jobs.getSnapshot()).toMatchObject({
      phase: 'ready',
      records: [],
      error: null,
    })

    pending.resolve({
      ok: true,
      value: {
        ok: true,
        value: { records: [], total: 0, pageNumber: 1, pageSize: 20 },
      },
    })
    await refreshing
  })
})
