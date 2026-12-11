import { describe, expect, it } from 'vitest'
import {
  jobDetailSchema,
  jobListSchema,
  parseMerchantReportResponse,
  reportListSchema,
  shopListSchema,
} from '../src/protocol.ts'

describe('merchant report protocol', () => {
  it('maps the report catalog while preserving IDs and unknown schema keywords', () => {
    const result = parseMerchantReportResponse(200, {
      code: '00000',
      message: '成功',
      data: [{
        id: '2130129613223895041',
        report_name: '周报',
        description: '生成客户周报',
        parameter_schema: {
          type: 'object',
          'x-vendor-option': { source: 'merchant' },
          required: ['date_period'],
          properties: {
            date_period: {
              type: 'object',
              title: '取数周期',
              required: ['from', 'to'],
              properties: {
                from: { type: 'string', format: 'date' },
                to: { type: 'string', format: 'date' },
              },
            },
          },
        },
        sort_order: 100,
        selected: false,
      }],
    }, reportListSchema)

    expect(result).toEqual({
      ok: true,
      value: [{
        id: '2130129613223895041',
        name: '周报',
        description: '生成客户周报',
        parameterSchema: {
          type: 'object',
          'x-vendor-option': { source: 'merchant' },
          required: ['date_period'],
          properties: {
            date_period: {
              type: 'object',
              title: '取数周期',
              required: ['from', 'to'],
              properties: {
                from: { type: 'string', format: 'date' },
                to: { type: 'string', format: 'date' },
              },
            },
          },
        },
        sortOrder: 100,
        selected: false,
      }],
    })
  })

  it('orders report samples by their client display order', () => {
    const result = reportListSchema.parse([
      {
        id: 'report-2',
        report_name: '月报',
        parameter_schema: { type: 'object' },
        sort_order: 20,
        selected: false,
      },
      {
        id: 'report-1',
        report_name: '周报',
        parameter_schema: { type: 'object' },
        sort_order: 10,
        selected: true,
      },
    ])

    expect(result.map(report => report.id)).toEqual(['report-1', 'report-2'])
  })

  it('maps enabled shops without converting their IDs to numbers', () => {
    const result = parseMerchantReportResponse(200, {
      code: '00000',
      message: '成功',
      data: {
        records: [{
          shop_id: '2128761013711937537',
          shop_name: '南窗物香氛旗舰店',
          status: 'ENABLED',
          platform_accounts: [{ platform: 'TAOBAO' }],
        }],
      },
    }, shopListSchema)

    expect(result).toEqual({
      ok: true,
      value: [{
        id: '2128761013711937537',
        name: '南窗物香氛旗舰店',
        status: 'ENABLED',
        platforms: ['TAOBAO'],
      }],
    })
  })

  it('maps a paginated job page with its server pagination values', () => {
    const result = parseMerchantReportResponse(200, {
      code: '00000',
      message: '成功',
      data: {
        records: [{
          id: '1830000000000000004',
          report_id: '1830000000000000001',
          report_name: '店铺经营日报',
          status: 'SUCCEEDED',
          error_code: null,
          error_message: null,
          created_at: '2026-12-08T10:00:00+08:00',
          finished_at: '2026-12-08T10:05:00+08:00',
        }],
        total: 1,
        page_number: 1,
        page_size: 20,
      },
    }, jobListSchema)

    expect(result).toEqual({
      ok: true,
      value: {
        records: [{
          id: '1830000000000000004',
          reportId: '1830000000000000001',
          reportName: '店铺经营日报',
          status: 'SUCCEEDED',
          errorCode: undefined,
          errorMessage: undefined,
          createdAt: '2026-12-08T10:00:00+08:00',
          finishedAt: '2026-12-08T10:05:00+08:00',
        }],
        total: 1,
        pageNumber: 1,
        pageSize: 20,
      },
    })
  })

  it('accepts a canceled report job in a page', () => {
    const result = parseMerchantReportResponse(200, {
      code: '00000',
      message: '成功',
      data: {
        records: [{
          id: 'job-canceled',
          report_id: 'report-1',
          report_name: '店铺周报',
          status: 'CANCELED',
          error_code: 'REPORT_JOB_CANCELED',
          error_message: '任务已由平台管理员取消',
          created_at: '2026-12-09T09:57:16Z',
          finished_at: '2026-12-09T09:59:16Z',
        }],
        total: 1,
        page_number: 1,
        page_size: 20,
      },
    }, jobListSchema)

    expect(result).toMatchObject({
      ok: true,
      value: {
        records: [{
          id: 'job-canceled',
          status: 'CANCELED',
          errorCode: 'REPORT_JOB_CANCELED',
        }],
        total: 1,
      },
    })
  })

  it('maps all three downloadable artifacts from job detail', () => {
    const result = parseMerchantReportResponse(200, {
      code: '00000',
      message: '成功',
      data: {
        id: '1830000000000000004',
        report_id: '1830000000000000001',
        report_name: '店铺经营日报',
        status: 'SUCCEEDED',
        error_code: null,
        error_message: null,
        created_at: '2026-12-08T10:00:00+08:00',
        finished_at: '2026-12-08T10:05:00+08:00',
        parameter_values: { date_period: { from: '2026-11-01', to: '2026-11-30' } },
        shop_ids: ['1830000000000000002'],
        started_at: '2026-12-08T10:00:10+08:00',
        artifacts: [
          {
            type: 'HTML',
            file_name: 'report.html',
            content_type: 'text/html',
            size_bytes: 102400,
            download_url: 'https://imgtest.example/report.html',
          },
          {
            type: 'MARKDOWN',
            file_name: 'data.md',
            content_type: 'text/markdown',
            size_bytes: 8192,
            download_url: 'https://imgtest.example/data.md',
          },
          {
            type: 'JSON',
            file_name: 'data.json',
            content_type: 'application/json',
            size_bytes: 65536,
            download_url: 'https://imgtest.example/data.json',
          },
        ],
      },
    }, jobDetailSchema)

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('expected successful job detail')
    expect(result.value.shopIds).toEqual(['1830000000000000002'])
    expect(result.value.artifacts.map(artifact => artifact.type)).toEqual(['HTML', 'MARKDOWN', 'JSON'])
  })

  it('preserves stable backend error codes and messages', () => {
    expect(parseMerchantReportResponse(400, {
      code: 'B0490',
      message: '任务参数不符合 Schema',
      data: null,
    }, reportListSchema)).toEqual({
      ok: false,
      code: 'B0490',
      message: '任务参数不符合 Schema',
      status: 400,
    })
  })

  it('rejects a malformed successful envelope as a protocol failure', () => {
    expect(parseMerchantReportResponse(200, {
      code: '00000',
      message: '成功',
      data: { records: [] },
    }, reportListSchema)).toEqual({
      ok: false,
      code: 'merchant-report/protocol',
      message: '报表服务返回了无法识别的数据',
      status: 200,
    })
  })
})
