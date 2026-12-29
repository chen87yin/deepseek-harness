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
            }],
            total: 1,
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
          data: { records, total: records.length, page_number: 1, page_size: 20 },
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

  it('selects, generates, refreshes, and exposes downloadable artifacts', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-report-center'))
    await page.getByRole('button', { name: 'Report center', exact: true }).click()
    const report = page.getByRole('button', { name: '周报', exact: true })
    await report.waitFor()
    await expectReportContentCentered(page)
    await captureReportCenter(page, 'catalog-desktop-light')
    await report.click()
    const detail = page.getByLabel('Report details', { exact: true })
    await captureReportCenter(page, 'reports-desktop-light')
    const usage = detail.getByRole('switch', { name: 'Enable this report', exact: true })
    await usage.click()
    await expect.poll(() => detail.getByText('Enabled', { exact: true }).count()).toBe(1)
    await detail.getByRole('button', { name: 'Generate report', exact: true }).click()
    await page.getByRole('radio', { name: '测试店铺', exact: true }).check()
    await page.getByLabel('From', { exact: true }).fill('2026-12-01')
    await page.getByLabel('To', { exact: true }).fill('2026-12-07')
    await page.getByRole('button', { name: 'Generate', exact: true }).click()
    await page.getByLabel('Run details', { exact: true }).waitFor()
    expect(await page.getByRole('button', { name: 'Download', exact: true }).count()).toBe(3)
    await captureReportCenter(page, 'run-detail-desktop-light')
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(true)
    await captureReportCenter(page, 'run-detail-desktop-dark')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Close run details', exact: true }).click()
    await page.getByRole('tab', { name: /^Reports / }).click()
    await captureReportCenter(page, 'catalog-narrow-dark')
    await report.click()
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
    await page.getByRole('row', { name: '周报', exact: true }).click()
    await page.getByRole('button', { name: 'Add to chat', exact: true }).first().click()
    await expect.poll(() => page.locator('[data-composer-input]').count()).toBe(1)
    await expect.poll(() => page.locator('[title="report.html"]').count()).toBe(1)
    await expect.poll(() => existsSync(join(scaffold.workspaceCwd, 'workspace', '.dsh', 'reports', 'report.html'))).toBe(true)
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
  const heading = page.getByRole('heading', { name: 'Report center', exact: true })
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
