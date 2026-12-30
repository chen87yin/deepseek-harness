/** Real Web composition for the multi-shop configuration Settings section. */
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Locator, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { launchWebScaffold, watchConsole, type WebScaffold } from './scaffold.ts'
import { openSettings, ZH_BROWSER_LOCALE } from './support.ts'

const HOST_PACKAGE = fileURLToPath(new URL('../../../packages/downstream/shop-management/package.json', import.meta.url))
const UI_PACKAGE = fileURLToPath(new URL('../../../packages/downstream/shop-management-ui/package.json', import.meta.url))
const SQLITE_PACKAGE = fileURLToPath(new URL('../../../packages/storage/storage-sqlite/package.json', import.meta.url))
const OVERLAY = fileURLToPath(new URL('./fixtures/shop-management.overlay.yml', import.meta.url))

async function openShopSection(page: Page, palette: 'Light' | 'Dark') {
  await openSettings(page, 'en')
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true })
  await dialog.getByRole('button', { name: palette, exact: true }).click()
  await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(palette === 'Dark')
  const sectionButton = dialog.getByRole('button', { name: 'Multi-shop configuration', exact: true })
  await sectionButton.click()
  await expect.poll(() => sectionButton.getAttribute('aria-current')).toBe('true')
  await expect.poll(() => dialog.getByText('No shop accounts configured', { exact: true }).count(), { timeout: 15_000 }).toBe(1)
  return dialog
}

async function assertSingleLine(locator: Locator): Promise<void> {
  const height = await locator.evaluate(node => node.scrollHeight)
  const clientHeight = await locator.evaluate(node => node.clientHeight)
  expect(height).toBeLessThanOrEqual(clientHeight)
}

async function assertNoOverflow(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true })
  const viewport = page.viewportSize()
  expect(viewport).not.toBeNull()
  const box = await dialog.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.x).toBeGreaterThanOrEqual(0)
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width + 1)
  expect(await dialog.evaluate(node => node.scrollWidth)).toBeLessThanOrEqual(await dialog.evaluate(node => node.clientWidth) + 1)
}

describe('web e2e: multi-shop configuration settings', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>
  beforeAll(async () => {
    scaffold = await launchWebScaffold({
      extraOverlayPath: OVERLAY,
      extraInstallAnchors: [HOST_PACKAGE, UI_PACKAGE, SQLITE_PACKAGE],
    })
    browser = await chromium.launch()
    page = await browser.newPage({ viewport: { width: 390, height: 800 }, locale: 'en-US' })
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('renders and operates the real Multi-shop configuration Settings section at both themes and widths', async () => {
    onTestFailed(async () => {
      await page.screenshot({ path: '.artifacts/shop-management-e2e-failure.png', fullPage: true })
      console.log((await page.locator('body').innerText()).slice(0, 2000))
      const failingDialog = page.getByRole('dialog', { name: 'Settings', exact: true })
      console.log('dialog text', (await failingDialog.textContent())?.slice(0, 2000))
      console.log('console tripwire', JSON.stringify(tripwire))
    })

    for (const palette of ['Light', 'Dark'] as const) {
      for (const width of [390, 1680]) {
        await page.setViewportSize({ width, height: 900 })
        const dialog = await openShopSection(page, palette)
        await dialog.getByRole('region', { name: 'User browser', exact: true }).waitFor({ timeout: 15_000 })
        await dialog.getByText('Google Chrome', { exact: true }).waitFor({ timeout: 15_000 })
        await dialog.getByRole('button', { name: 'Rescan', exact: true }).waitFor({ timeout: 15_000 })
        const addAccount = dialog.getByRole('button', { name: 'Add account', exact: true })
        await assertSingleLine(addAccount)
        await assertNoOverflow(page)

        await addAccount.click()
        await dialog.getByRole('heading', { name: 'Add account', exact: true }).waitFor({ timeout: 15_000 })
        const password = dialog.getByLabel('Password', { exact: true })
        await password.waitFor({ timeout: 15_000 })
        await password.focus()
        await expect.poll(() => password.evaluate(node => document.activeElement === node)).toBe(true)
        await dialog.getByRole('button', { name: 'Save account', exact: true }).waitFor({ timeout: 15_000 })
        expect(await dialog.getByRole('button', { name: 'Collect now', exact: true }).count()).toBe(0)
        await assertNoOverflow(page)
        await dialog.getByRole('button', { name: 'Back', exact: true }).click()

        await dialog.getByRole('button', { name: 'Adjust collection task', exact: true }).click()
        const scheduleDialog = page.getByRole('dialog', { name: 'Adjust collection task', exact: true })
        await scheduleDialog.waitFor({ timeout: 15_000 })
        await scheduleDialog.getByRole('button', { name: 'Save schedule', exact: true }).waitFor({ timeout: 15_000 })
        await scheduleDialog.getByRole('button', { name: 'Cancel', exact: true }).last().click()

        await page.screenshot({ path: `.artifacts/shop-management-e2e-${palette.toLowerCase()}-${width}.png`, fullPage: true })
        await page.keyboard.press('Escape')
        await dialog.waitFor({ state: 'hidden' })
      }
    }

    expect(tripwire.warnings).toEqual([])
    expect(tripwire.pageErrors).toEqual([])
  })

  it('keeps the Chinese Add account label on one line at 1680px', async () => {
    const zhPage = await browser.newPage({ viewport: { width: 1680, height: 900 }, locale: ZH_BROWSER_LOCALE })
    await zhPage.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await zhPage.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    await openSettings(zhPage, 'zh')
    const dialog = zhPage.getByRole('dialog', { name: '设置', exact: true })
    await dialog.getByRole('button', { name: '多店配置', exact: true }).click()
    const addAccount = dialog.getByRole('button', { name: '新增账号', exact: true })
    await addAccount.waitFor({ timeout: 15_000 })
    await assertSingleLine(addAccount)
    await zhPage.close()
  })

  it('returns to the shop list after saving a new account', async () => {
    const flowPage = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'en-US' })
    const flowTripwire = watchConsole(flowPage)
    await flowPage.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await flowPage.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    try {
      const dialog = await openShopSection(flowPage, 'Light')
      await dialog.getByRole('button', { name: 'Add account', exact: true }).click()
      await dialog.getByRole('heading', { name: 'Add account', exact: true }).waitFor({ timeout: 15_000 })
      await dialog.getByLabel('Shop name', { exact: true }).fill('南窗物香')
      await dialog.getByLabel('Login account', { exact: true }).fill('login-account')
      await dialog.getByLabel('Password', { exact: true }).fill('secret-value')
      await dialog.getByRole('button', { name: 'Save account', exact: true }).click()

      await expect.poll(() => dialog.getByText('南窗物香', { exact: true }).count(), { timeout: 15_000 }).toBe(1)
      expect(await dialog.getByText('login-account', { exact: true }).count()).toBe(1)
      expect(await dialog.getByRole('heading', { name: 'Add account', exact: true }).count()).toBe(0)
      expect(await dialog.getByRole('button', { name: 'Add account', exact: true }).count()).toBe(1)
      expect(flowTripwire.warnings).toEqual([])
      expect(flowTripwire.pageErrors).toEqual([])
    } finally {
      await flowPage.close()
    }
  })
})
