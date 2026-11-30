import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import type { AgentHandle } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import EnterpriseMedia from '@deepseek-ai/dsh-enterprise-media/src/index.ts'
import * as ToolEnterpriseMedia from '@deepseek-ai/dsh-tool-enterprise-media'
import { launchWebScaffold, watchConsole, type WebScaffold } from './scaffold.ts'
import { expandOwningTurnProcess, newEnglishPage, saveFailureShot } from './support.ts'

const snapshotDir = fileURLToPath(new URL('../../../snapshots/web/minimal-generated-video', import.meta.url))
const mediaUiPackage = fileURLToPath(new URL('../../../packages/downstream/enterprise-media-ui/package.json', import.meta.url))
const overlay = fileURLToPath(new URL('./enterprise-media-streaming.overlay.yml', import.meta.url))
const prompt = 'Use generate_video to make a red sphere video. Then reply exactly MINIMAL_GENERATED_VIDEO_OK and stop.'

describe('enterprise media streaming', () => {
  let scaffold: WebScaffold
  let handle: AgentHandle
  let browser: Browser | undefined
  let page: Page | undefined

  beforeAll(async () => {
    scaffold = await launchWebScaffold({
      replayFixture: join(snapshotDir, 'session.v4.jsonl'),
      compareReplaySession: false,
      paceMs: 10,
      extraOverlayPath: overlay,
      extraInstallAnchors: [mediaUiPackage],
    })
    await scaffold.ctx.plugin(EnterpriseMedia, { maxBytes: 512 * 1024 * 1024 }).await()
    handle = await scaffold.ctx.agents.create({
      sessionId: brandString<SessionId>('tmp-enterprise-media-smoke'),
      meta: { cwd: scaffold.workspaceCwd, agentPreset: 'minimal' },
      agentOptions: { provider: 'deepseek-official', model: 'deepseek-v4-flash-vision-exp' },
      setup: async (agentCtx) => {
        await scaffold.ctx.agentPresets.mount(agentCtx, 'minimal')
        agentCtx.provide('enterpriseModelGateway', {
          generateVideo: async () => ({
            model: 'wan3.0-video',
            video: {
              data: Buffer.from('000000186674797069736f6d', 'hex'),
              mediaType: 'video/mp4',
              taskId: 'tmp-video-task',
            },
          }),
        } as never)
        await agentCtx.plugin(ToolEnterpriseMedia).await()
      },
    })
    handle.agent.followup(createUserMessage({ content: [{ type: 'text', text: prompt }], source: { kind: 'user' } }))
    await handle.agent.whenIdle()
  })

  afterAll(async () => {
    const failures: unknown[] = []
    await page?.close().catch((error: unknown) => failures.push(error))
    await browser?.close().catch((error: unknown) => failures.push(error))
    await handle?.dispose().catch((error: unknown) => failures.push(error))
    await scaffold?.close().catch((error: unknown) => failures.push(error))
    if (failures.length === 1) throw failures[0]
    if (failures.length > 1) throw new AggregateError(failures, 'enterprise media test teardown failed')
  })

  it('loads the generated video through the authenticated streaming route', async () => {
    onTestFailed(() => { if (page !== undefined) void saveFailureShot(page, 'tmp-enterprise-media') })
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    const tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    await page.locator('[role="treeitem"]').first().click()
    await page.locator('[role="treeitem"]').nth(1).click()
    await page.getByText('MINIMAL_GENERATED_VIDEO_OK', { exact: true }).waitFor()
    const media = page.locator('[data-generated-media="video"]').first()
    await expandOwningTurnProcess(page, media)
    const video = page.locator('video').first()
    const src = await video.getAttribute('src')
    await video.waitFor({ state: 'visible', timeout: 30_000 })
    if (src === null) throw new Error('generated video has no source')
    const browserResult = await page.evaluate(async (url) => {
      const response = await fetch(url)
      const ranged = await fetch(url, { headers: { Range: 'bytes=0-5' } })
      return {
        status: response.status,
        bytes: (await response.arrayBuffer()).byteLength,
        rangeStatus: ranged.status,
        rangeBytes: (await ranged.arrayBuffer()).byteLength,
        contentRange: ranged.headers.get('content-range'),
      }
    }, src)
    expect(browserResult).toEqual({
      status: 200,
      bytes: 12,
      rangeStatus: 206,
      rangeBytes: 6,
      contentRange: 'bytes 0-5/12',
    })
    expect(src).toContain('/api/enterprise-media?')
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
  }, 60_000)
})
