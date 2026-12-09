import { describe, expect, it, vi } from 'vitest'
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
    setReportSelected: vi.fn(async () => ({
      ok: true as const,
      value: { ok: true as const, value: null },
    })),
    listJobs: vi.fn(async () => ({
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
})
