import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { TemplateCatalog } from '../src/template.ts'

const EXTENSION_ID = 'dlioojcceacbffnbinpchecondjfkaje'
const roots: string[] = []

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'dsh-bridge-template-'))
  roots.push(root)
  const templateRoot = join(root, 'templates')
  const templateDirectory = join(templateRoot, 'chrome-template')
  const templateMarkerPath = join(root, 'chrome-template.json')
  await mkdir(templateDirectory, { recursive: true })
  const canonicalDirectory = await realpath(templateDirectory)
  const marker = {
    schemaVersion: 1,
    state: 'ready',
    templateDirectory: canonicalDirectory,
    extensionId: EXTENSION_ID,
    extensionVersion: '0.1.0',
    chromeVersion: '147.0.0.0',
    initializedAt: '2026-12-16T10:00:00.000Z',
  }
  await writeFile(templateMarkerPath, JSON.stringify(marker))
  return {
    templateRoot,
    templateDirectory: canonicalDirectory,
    templateMarkerPath,
    marker,
  }
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

function request(template: Awaited<ReturnType<typeof fixture>>, override = {}) {
  return {
    state: 'ready' as const,
    templateDirectory: template.templateDirectory,
    extensionId: EXTENSION_ID,
    extensionVersion: '0.1.0',
    chromeVersion: '147.0.0.0',
    initializedAt: '2026-12-16T10:00:00.000Z',
    reason: null,
    ...override,
  }
}

describe('TemplateCatalog', () => {
  it('records a validated ready template without copying it', async () => {
    const template = await fixture()
    const catalog = new TemplateCatalog({
      templateRoot: template.templateRoot,
      templateMarkerPath: template.templateMarkerPath,
      extensionId: EXTENSION_ID,
      isSessionProfile: () => false,
    })

    await expect(catalog.sync(request(template))).resolves.toEqual({
      accepted: true,
      state: 'ready',
    })
    expect(catalog.requireReady()).toEqual({
      templateDirectory: template.templateDirectory,
      extensionId: EXTENSION_ID,
      extensionVersion: '0.1.0',
      chromeVersion: '147.0.0.0',
      initializedAt: '2026-12-16T10:00:00.000Z',
    })
  })

  it.each(['not_initialized', 'stale', 'error'] as const)('clears availability for %s', async (state) => {
    const template = await fixture()
    const catalog = new TemplateCatalog({
      templateRoot: template.templateRoot,
      templateMarkerPath: template.templateMarkerPath,
      extensionId: EXTENSION_ID,
      isSessionProfile: () => false,
    })
    await catalog.sync(request(template))

    await expect(catalog.sync(request(template, { state }))).resolves.toEqual({
      accepted: true,
      state,
    })
    expect(() => catalog.requireReady()).toThrow(expect.objectContaining({ code: 'TEMPLATE_NOT_READY' }))
  })

  it('rejects mismatched or invalid marker data and clears a previous template', async () => {
    const template = await fixture()
    const catalog = new TemplateCatalog({
      templateRoot: template.templateRoot,
      templateMarkerPath: template.templateMarkerPath,
      extensionId: EXTENSION_ID,
      isSessionProfile: () => false,
    })
    await catalog.sync(request(template))

    await expect(catalog.sync(request(template, { extensionVersion: '9.9.9' }))).rejects.toMatchObject({
      code: 'TEMPLATE_INVALID',
    })
    expect(() => catalog.requireReady()).toThrow(expect.objectContaining({ code: 'TEMPLATE_NOT_READY' }))
  })

  it('rejects a template directory that is the current session profile', async () => {
    const template = await fixture()
    const catalog = new TemplateCatalog({
      templateRoot: template.templateRoot,
      templateMarkerPath: template.templateMarkerPath,
      extensionId: EXTENSION_ID,
      isSessionProfile: candidate => candidate === template.templateDirectory,
    })

    await expect(catalog.sync(request(template))).rejects.toMatchObject({
      code: 'TEMPLATE_INVALID',
    })
  })

  it('rejects every marker mismatch and malformed marker content', async () => {
    const wrongExtension = await fixture()
    const wrongExtensionCatalog = new TemplateCatalog({
      templateRoot: wrongExtension.templateRoot,
      templateMarkerPath: wrongExtension.templateMarkerPath,
      extensionId: EXTENSION_ID,
      isSessionProfile: () => false,
    })
    await expect(wrongExtensionCatalog.sync(request(wrongExtension, {
      extensionId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    }))).rejects.toMatchObject({ code: 'TEMPLATE_INVALID' })

    for (const override of [
      { templateDirectory: 'C:\\different-template' },
      { extensionId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
      { chromeVersion: '999.0.0.0' },
      { initializedAt: '2026-12-17T10:00:00.000Z' },
    ]) {
      const template = await fixture()
      await writeFile(template.templateMarkerPath, JSON.stringify({ ...template.marker, ...override }))
      const catalog = new TemplateCatalog({
        templateRoot: template.templateRoot,
        templateMarkerPath: template.templateMarkerPath,
        extensionId: EXTENSION_ID,
        isSessionProfile: () => false,
      })
      await expect(catalog.sync(request(template))).rejects.toMatchObject({ code: 'TEMPLATE_INVALID' })
    }

    const template = await fixture()
    await writeFile(template.templateMarkerPath, '{invalid')
    const catalog = new TemplateCatalog({
      templateRoot: template.templateRoot,
      templateMarkerPath: template.templateMarkerPath,
      extensionId: EXTENSION_ID,
      isSessionProfile: () => false,
    })
    await expect(catalog.sync(request(template))).rejects.toMatchObject({ code: 'TEMPLATE_INVALID' })
  })
})
