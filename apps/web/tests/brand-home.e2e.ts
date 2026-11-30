/** Keyless real-profile checks for the shipped product brand and theme switching. */
import { mkdir, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { launchWebScaffold, watchConsole, type WebScaffold } from './scaffold.ts'
import { ZH_BROWSER_LOCALE } from './support.ts'

const artifacts = fileURLToPath(new URL('../../../.artifacts/brand-home/', import.meta.url))
const brandPackage = fileURLToPath(new URL('../../../packages/downstream/enterprise-brand/package.json', import.meta.url))
const overlay = fileURLToPath(new URL('./brand-home.overlay.yml', import.meta.url))

describe('product brand in the default web profile', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let consoleState: ReturnType<typeof watchConsole>
  let captureDir: string

  beforeAll(async () => {
    await mkdir(artifacts, { recursive: true })
    captureDir = await mkdtemp(join(artifacts, 'run-'))
    scaffold = await launchWebScaffold({
      firstUse: true,
      extraOverlayPath: overlay,
      extraInstallAnchors: [brandPackage],
    })
    browser = await chromium.launch()
    page = await browser.newPage({ viewport: { width: 1440, height: 960 }, locale: ZH_BROWSER_LOCALE })
    consoleState = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl)
    await page.locator('img[src*="shihe-mark-"]').first().waitFor()
    await page.locator('[data-composer-input]').waitFor()
  }, 120_000)

  afterAll(async () => {
    try {
      await browser?.close()
    } finally {
      await scaffold?.close()
    }
  })

  it('mounts the 24px sidebar and 34px home marks with the compact name', async () => {
    const marks = page.locator('img[src*="shihe-mark-"]')
    // Each slot carries one light and one dark asset; CSS reveals one of each.
    await expect.poll(() => marks.count()).toBe(4)
    const sizes = (await marks.evaluateAll(nodes => nodes
      .filter(node => getComputedStyle(node).display !== 'none')
      .map(node => node.getBoundingClientRect().width)))
      .sort((left, right) => left - right)
    expect(sizes).toEqual([24, 34])
    expect(await page.getByText('十禾经智', { exact: true }).first().isVisible()).toBe(true)
    await page.screenshot({ path: `${captureDir}/light.png` })
  })

  it('follows the app theme attribute independently from the operating-system media query', async () => {
    await page.evaluate(() => { document.body.toggleAttribute('data-ds-dark-theme', true) })
    await expect.poll(() => page.locator('img[src*="shihe-mark-dark"]:visible').count()).toBe(2)
    await page.screenshot({ path: `${captureDir}/dark.png` })
    await page.evaluate(() => { document.body.toggleAttribute('data-ds-dark-theme', false) })
    await expect.poll(() => page.locator('img[src*="shihe-mark-light"]:visible').count()).toBe(2)
  })

  it('keeps the mark and composer reachable at a narrow width', async () => {
    await page.setViewportSize({ width: 390, height: 844 })
    await expect.poll(() => page.locator('[data-composer-input]').isVisible()).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await page.screenshot({ path: `${captureDir}/narrow.png` })
  })

  it('loads the default composition without browser errors', async () => {
    expect(consoleState.pageErrors).toEqual([])
    expect(consoleState.warnings).toEqual([])
  })
})
