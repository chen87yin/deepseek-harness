// Real-composition coverage for the merchant report Host and Client plugins.
import { createServer, type Server } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AddressInfo } from 'node:net'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { launchWebScaffold, watchConsole, type WebScaffold } from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, saveFailureShot } from './support.ts'

const HOST_PACKAGE = fileURLToPath(new URL('../../../packages/downstream/merchant-report/package.json', import.meta.url))
const UI_PACKAGE = fileURLToPath(new URL('../../../packages/downstream/merchant-report-ui/package.json', import.meta.url))
const ACCOUNT_PACKAGE = fileURLToPath(new URL('./fixtures/plugins/report-center-account/package.json', import.meta.url))
const REPORT_ARTIFACTS = {
  HTML: { fileName: 'report.html', contentType: 'text/html' },
  MARKDOWN: { fileName: 'data.md', contentType: 'text/markdown' },
  JSON: { fileName: 'data.json', contentType: 'application/json' },
} as const

describe('web e2e: merchant report center', () => {
  let server: Server
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>
  let baseUrl: string
  let selected = false
  let submitted = false

  beforeAll(async () => {
    server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1')
      const send = (status: number, body: unknown): void => {
        response.writeHead(status, { 'content-type': 'application/json' })
        response.end(JSON.stringify(body))
      }
      if (request.method === 'GET' && url.pathname === '/api/v1/report-tasks') {
        send(200, {
          code: '00000',
          message: '成功',
          data: [{
            id: 'report-1',
            report_name: '周报',
            description: '汇总每周经营数据',
            parameter_schema: {
              type: 'object',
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
            sort_order: 10,
            selected,
          }, {
            id: 'report-2',
            report_name: '百灵品牌特秀日报',
            description: '按订单查看品牌特秀消耗',
            parameter_schema: {
              type: 'object',
              required: ['date_period', 'keyword'],
              properties: {
                date_period: {
                  type: 'object',
                  title: '统计周期',
                  required: ['from', 'to'],
                  properties: {
                    from: { type: 'string', format: 'date' },
                    to: { type: 'string', format: 'date' },
                  },
                },
                keyword: {
                  type: 'string',
                  title: '订单 ID',
                  description: '例如 92362008',
                },
              },
            },
            sort_order: 20,
            selected: true,
          }],
        })
        return
      }
      if ((request.method === 'PUT' || request.method === 'DELETE') && url.pathname === '/api/v1/report-tasks/report-1/selection') {
        selected = request.method === 'PUT'
        send(200, { code: '00000', message: '成功', data: null })
        return
      }
      if (request.method === 'GET' && url.pathname === '/api/v1/shops') {
        send(200, {
          code: '00000',
          message: '成功',
          data: {
            records: [{
              shop_id: 'shop-1',
              shop_name: '测试店铺',
              status: 'ENABLED',
              platform_accounts: [{ platform: 'TAOBAO' }],
            }, {
              shop_id: 'shop-2',
              shop_name: '停用店铺',
              status: 'DISABLED',
              platform_accounts: [{ platform: 'DOUYIN' }],
            }],
            total: 2,
            page_number: 1,
            page_size: 10,
          },
        })
        return
      }
      if (request.method === 'POST' && url.pathname === '/api/v1/report-jobs') {
        submitted = true
        send(202, {
          code: '00000',
          message: '成功',
          data: { task_id: 'job-1', status: 'QUEUED', created_at: '2026-12-09T10:00:00Z' },
        })
        return
      }
      if (request.method === 'GET' && url.pathname === '/api/v1/report-jobs') {
        const records = submitted ? [{
          id: 'job-1',
          report_id: 'report-1',
          report_name: '周报',
          status: 'SUCCEEDED',
          error_code: null,
          error_message: null,
          created_at: '2026-12-09T10:00:00Z',
          finished_at: '2026-12-09T10:01:00Z',
        }] : []
        send(200, {
          code: '00000',
          message: '成功',
          data: { records, total: records.length, page_number: 1, page_size: 10 },
        })
        return
      }
      if (request.method === 'GET' && url.pathname === '/api/v1/report-jobs/job-1') {
        send(200, {
          code: '00000',
          message: '成功',
          data: {
            id: 'job-1',
            report_id: 'report-1',
            report_name: '周报',
            status: 'SUCCEEDED',
            error_code: null,
            error_message: null,
            created_at: '2026-12-09T10:00:00Z',
            finished_at: '2026-12-09T10:01:00Z',
            parameter_values: { date_period: { from: '2026-12-01', to: '2026-12-07' } },
            shop_ids: ['shop-1'],
            started_at: '2026-12-09T10:00:01Z',
            artifacts: (['HTML', 'MARKDOWN', 'JSON'] as const).map((type) => {
              const artifact = REPORT_ARTIFACTS[type]
              return {
                type,
                file_name: artifact.fileName,
                content_type: artifact.contentType,
                size_bytes: 100,
                download_url: `${baseUrl}/files/${type.toLowerCase()}`,
              }
            }),
          },
        })
        return
      }
      if (request.method === 'GET' && url.pathname.startsWith('/files/')) {
        response.writeHead(200, { 'content-type': 'text/plain' })
        response.end(`artifact ${url.pathname}`)
        return
      }
      response.writeHead(404)
      response.end()
    })
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
    baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`
    const directory = mkdtempSync(join(tmpdir(), 'dsh-report-center-e2e-'))
    const overlay = join(directory, 'overlay.yml')
    writeFileSync(overlay, [
      '- id: typert-loader',
      '  config:',
      "    packages: ['@deepseek-ai/dsh-file-reference', '@deepseek-ai/dsh-merchant-report']",
      '- insert:',
      '    - id: report-center-test-account',
      '      name: "@fixture/report-center-account"',
      '    - id: merchant-report',
      '      name: "@deepseek-ai/dsh-merchant-report"',
      '      config:',
      `        apiBaseUrl: ${baseUrl}/api/v1`,
      '    - id: merchant-report-ui',
      '      name: "@deepseek-ai/dsh-merchant-report-ui"',
      '',
    ].join('\n'))
    scaffold = await launchWebScaffold({
      extraOverlayPath: overlay,
      extraInstallAnchors: [ACCOUNT_PACKAGE, HOST_PACKAGE, UI_PACKAGE],
    })
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    await page.setViewportSize({ width: 1280, height: 800 })
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    await connectFreshWorkspace(page, scaffold.workspaceCwd)
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
    await new Promise<void>((resolve) => { server?.close(() => { resolve() }) })
  })

  it('matches the report center design across catalog, schedule, generation, and run handoff', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-report-center'))
    await page.getByRole('button', { name: 'Report center', exact: true }).click()
    const report = page.getByRole('button', { name: 'View report details: 周报', exact: true })
    await report.waitFor()
    const detail = page.getByLabel('Report details', { exact: true })
    await detail.waitFor()
    await expectReportContentCentered(page)
    await captureReportCenter(page, 'reports-desktop-light')
    const usage = detail.getByRole('switch', { name: 'Enable this report', exact: true })
    await usage.click()
    await expect.poll(() => detail.getByText('Enabled', { exact: true }).count()).toBe(2)
    await captureReportCenter(page, 'report-enabled-desktop-light')
    await detail.getByRole('button', { name: 'Close report details', exact: true }).click()
    await captureReportCenter(page, 'catalog-desktop-light')

    await page.getByRole('button', { name: 'Show create report options', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Schedule generation', exact: true }).click()
    await page.getByRole('heading', { name: 'Set execution schedule', exact: true }).waitFor()
    await page.getByRole('radio', { name: 'Weekly', exact: true }).waitFor()
    await captureReportCenter(page, 'schedule-desktop-light')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()

    await page.getByRole('button', { name: 'Create in chat: 周报', exact: true }).click()
    const composer = page.locator('[data-composer-input][contenteditable="true"]').last()
    await composer.waitFor({ timeout: 30_000 })
    await expect.poll(() => composer.innerText()).toContain('Report: 周报 (ID: report-1)')
    await captureReportCenter(page, 'chat-prompt-desktop-light')
    expect(await composer.innerText()).toContain('- 取数周期 (required): date range (start, end)')
    expect(await composer.innerText()).not.toContain('parameterSchema')
    const activeSessionKey = await page.locator('[data-row-key^="session:"][aria-selected="true"]')
      .first().getAttribute('data-row-key')
    expect(activeSessionKey).not.toBeNull()
    if (activeSessionKey === null) throw new Error('report center chat draft has no active session row')
    await page.getByRole('button', { name: 'Report center', exact: true }).click()
    await report.waitFor()
    await detail.waitFor()
    await detail.getByRole('button', { name: 'Generate report', exact: true }).click()
    await page.getByRole('heading', { name: 'Prepare this generation', exact: true }).waitFor()
    await page.getByRole('radio', { name: '测试店铺', exact: true }).check()
    expect(await page.getByRole('radio', { name: '停用店铺', exact: true }).isDisabled()).toBe(true)
    await page.getByLabel('From', { exact: true }).fill('2026-12-01')
    await page.getByLabel('To', { exact: true }).fill('2026-12-07')
    const generationSummary = page.getByRole('status', { name: 'This generation', exact: true })
    await expect.poll(() => generationSummary.innerText()).toContain('2026-12-01 to 2026-12-07')
    await captureReportCenter(page, 'generate-desktop-light')
    await page.getByRole('button', { name: 'Generate report', exact: true }).click()
    await page.getByLabel('Run details', { exact: true }).waitFor()
    await expect.poll(() => page.getByRole('button', { name: /^Download /u }).count()).toBe(3)
    await captureReportCenter(page, 'run-detail-desktop-light')
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(true)
    await captureReportCenter(page, 'run-detail-desktop-dark')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Close run details', exact: true }).click()
    await page.getByRole('tab', { name: /^Reports / }).click()
    await captureReportCenter(page, 'catalog-narrow-dark')
    const narrowList = page.getByRole('list', { name: 'Report catalog', exact: true })
    const narrowCreate = page.getByRole('button', { name: 'Create in chat: 周报', exact: true })
    await expect.poll(async () => {
      const [listBox, buttonBox] = await Promise.all([narrowList.boundingBox(), narrowCreate.boundingBox()])
      if (listBox === null || buttonBox === null) return false
      return buttonBox.x >= listBox.x - 1
        && buttonBox.x + buttonBox.width <= listBox.x + listBox.width + 1
    }).toBe(true)
    await report.click()
    await detail.waitFor()
    await expect.poll(() => page.evaluate(() =>
      document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    await captureReportCenter(page, 'reports-narrow-dark')
    await page.getByRole('button', { name: 'Generate report', exact: true }).click()
    await captureReportCenter(page, 'generate-narrow-dark')
    await page.emulateMedia({ colorScheme: 'light' })
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(false)
    await captureReportCenter(page, 'generate-narrow-light')
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.getByRole('tab', { name: /^Run history / }).click()
    const jobRow = page.getByRole('row', { name: '周报', exact: true })
    await jobRow.waitFor()
    await jobRow.click()
    await page.getByLabel('Run details', { exact: true }).waitFor()
    await expect.poll(() => page.getByRole('button', { name: 'Add to chat', exact: true }).count()).toBe(3)
    await page.getByRole('button', { name: 'Add to chat', exact: true }).first().click()
    await expect.poll(() => page.getByRole('button', { name: 'Added to chat', exact: true }).count()).toBe(1)
    await expect.poll(() => existsSync(join(scaffold.workspaceCwd, 'workspace', '.dsh', 'reports', 'report.html'))).toBe(true)
    await page.getByRole('button', { name: 'Add all to chat', exact: true }).click()
    await expect.poll(() => page.getByText('3 / 3 added', { exact: true }).count()).toBe(1)
    await expect.poll(() => existsSync(join(scaffold.workspaceCwd, 'workspace', '.dsh', 'reports', 'data.md'))).toBe(true)
    await expect.poll(() => existsSync(join(scaffold.workspaceCwd, 'workspace', '.dsh', 'reports', 'data.json'))).toBe(true)
    const allAdded = page.getByRole('button', { name: 'All artifacts have been added to chat', exact: true })
    expect(await allAdded.isDisabled()).toBe(true)
    await page.locator(`[data-row-key="${activeSessionKey}"]`).click()
    await expect.poll(() => page.locator('[data-composer-input]').count()).toBe(1)
    await expect.poll(() => page.locator('[title="report.html"]').count()).toBeGreaterThan(0)
    await expect.poll(() => page.locator('[title="data.md"]').count()).toBeGreaterThan(0)
    await expect.poll(() => page.locator('[title="data.json"]').count()).toBeGreaterThan(0)
    expect(tripwire.pageErrors).toEqual([])
  })
})

async function captureReportCenter(page: Page, name: string): Promise<void> {
  const directory = process.env.DSH_UI_CAPTURE_DIR
  if (directory === undefined) return
  mkdirSync(directory, { recursive: true })
  await page.screenshot({
    path: join(directory, `report-center-${name}.png`),
    animations: 'disabled',
  })
}

async function expectReportContentCentered(page: Page): Promise<void> {
  const section = page.getByTestId('report-center-page')
  const heading = page.getByRole('heading', { name: /Report center/u })
  const content = heading.locator('xpath=../..')
  const [sectionBox, contentBox] = await Promise.all([
    section.boundingBox(),
    content.boundingBox(),
  ])
  expect(sectionBox).not.toBeNull()
  expect(contentBox).not.toBeNull()
  const sectionCenter = sectionBox!.x + (sectionBox!.width / 2)
  const contentCenter = contentBox!.x + (contentBox!.width / 2)
  expect(Math.abs(contentCenter - sectionCenter)).toBeLessThanOrEqual(2)
}
