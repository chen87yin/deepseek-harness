/** Real Web composition for the multi-shop configuration Settings section. */
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { launchWebScaffold, watchConsole, type WebScaffold } from './scaffold.ts'
import { openSettings } from './support.ts'

const HOST_PACKAGE = fileURLToPath(new URL('../../../packages/downstream/shop-management/package.json', import.meta.url))
const UI_PACKAGE = fileURLToPath(new URL('../../../packages/downstream/shop-management-ui/package.json', import.meta.url))
const OVERLAY = fileURLToPath(new URL('./fixtures/shop-management.overlay.yml', import.meta.url))

async function openShopSection(page: Page) {
  await openSettings(page, 'en')
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true })
  const sectionButton = dialog.getByRole('button', { name: 'Multi-shop configuration', exact: true })
  await sectionButton.click()
  await expect.poll(() => sectionButton.getAttribute('aria-current')).toBe('true')
  await dialog.getByText('Multi-shop configuration', { exact: true }).waitFor()
  return dialog
}

describe('web e2e: multi-shop configuration settings', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>
  const previousLoginSkill = process.env.DSH_SHOP_MANAGEMENT_LOGIN_SKILL

  beforeAll(async () => {
    process.env.DSH_SHOP_MANAGEMENT_LOGIN_SKILL = 'platform-login'
    scaffold = await launchWebScaffold({
      extraOverlayPath: OVERLAY,
      extraInstallAnchors: [HOST_PACKAGE, UI_PACKAGE],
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
    if (previousLoginSkill === undefined) Reflect.deleteProperty(process.env, 'DSH_SHOP_MANAGEMENT_LOGIN_SKILL')
    else process.env.DSH_SHOP_MANAGEMENT_LOGIN_SKILL = previousLoginSkill
  })

  it('activates the real Multi-shop configuration Settings section without console warnings', async () => {
    onTestFailed(async () => {
      await page.screenshot({ path: '.artifacts/shop-management-e2e-failure.png', fullPage: true })
      console.log((await page.locator('body').innerText()).slice(0, 2000))
      const failingDialog = page.getByRole('dialog', { name: 'Settings', exact: true })
      console.log('dialog text', (await failingDialog.textContent())?.slice(0, 2000))
      console.log('console tripwire', JSON.stringify(tripwire))
    })

    const dialog = await openShopSection(page)
    await page.screenshot({ path: '.artifacts/shop-management-e2e-nav.png', fullPage: true })
    expect(tripwire.warnings).toEqual([])
    expect(tripwire.pageErrors).toEqual([])
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  })
})
