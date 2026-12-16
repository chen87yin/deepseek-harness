/** Synchronized Chrome template metadata without template ownership or copying. */

import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { BridgeError } from './error.ts'
import { containedPath, sameWindowsPath } from './paths.ts'
import type { BridgeSyncChromeTemplateParamsSchema } from './protocol.ts'

type SyncChromeTemplateParams = z.infer<typeof BridgeSyncChromeTemplateParamsSchema>

/** Validated template metadata retained by the bridge. */
export interface TemplateRecord {
  /** Canonical template profile directory. */
  templateDirectory: string
  /** Extension id installed in the template. */
  extensionId: string
  /** Installed extension version reported by the caller. */
  extensionVersion: string
  /** Chrome version reported by the caller. */
  chromeVersion: string
  /** Time the caller initialized the template. */
  initializedAt: string
}

/** Options that bind the catalog to deployment paths and bridge-owned profile ownership. */
export interface TemplateCatalogOptions {
  /** Configured root that must contain the template directory. */
  templateRoot: string
  /** Configured marker file produced by the template initializer. */
  templateMarkerPath: string
  /** Extension id every accepted template must contain. */
  extensionId: string
  /** Test whether a canonical directory is the bridge's active session profile. */
  isSessionProfile(candidate: string): boolean
}

const MarkerSchema = z.object({
  schemaVersion: z.literal(1),
  state: z.literal('ready'),
  templateDirectory: z.string().min(1),
  extensionId: z.string().min(1),
  extensionVersion: z.string().min(1),
  chromeVersion: z.string().min(1),
  initializedAt: z.iso.datetime({ offset: true }),
}).strict()

function invalid(cause?: unknown): BridgeError {
  return new BridgeError('TEMPLATE_INVALID', cause === undefined ? undefined : { cause })
}

/** Retains only the currently synchronized, validated Chrome template. */
export class TemplateCatalog {
  private current: TemplateRecord | undefined

  /** @param options - configured roots, expected extension, and active-profile ownership check. */
  constructor(private readonly options: TemplateCatalogOptions) {}

  /**
   * Apply a caller-reported template state and retain it only when ready and valid.
   * @param request - synchronized template description.
   * @returns the accepted public state.
   */
  async sync(request: SyncChromeTemplateParams): Promise<{ accepted: true; state: SyncChromeTemplateParams['state'] }> {
    this.current = undefined
    if (request.state !== 'ready') return { accepted: true, state: request.state }
    try {
      if (request.extensionId !== this.options.extensionId) throw invalid()
      const templateDirectory = await containedPath(
        this.options.templateRoot,
        request.templateDirectory,
        'directory',
      )
      if (this.options.isSessionProfile(templateDirectory)) throw invalid()
      const raw = await readFile(this.options.templateMarkerPath, 'utf8')
      const marker = MarkerSchema.parse(JSON.parse(raw))
      if (!sameWindowsPath(marker.templateDirectory, templateDirectory)
        || marker.extensionId !== request.extensionId
        || marker.extensionVersion !== request.extensionVersion
        || marker.chromeVersion !== request.chromeVersion
        || marker.initializedAt !== request.initializedAt) {
        throw invalid()
      }
      this.current = {
        templateDirectory,
        extensionId: request.extensionId,
        extensionVersion: request.extensionVersion,
        chromeVersion: request.chromeVersion,
        initializedAt: request.initializedAt,
      }
      return { accepted: true, state: 'ready' }
    } catch (error) {
      throw error instanceof BridgeError && error.code === 'TEMPLATE_INVALID'
        ? error
        : invalid(error)
    }
  }

  /**
   * Read the validated template or fail when no ready template is available.
   * @returns the current template metadata.
   */
  requireReady(): TemplateRecord {
    if (this.current === undefined) throw new BridgeError('TEMPLATE_NOT_READY')
    return { ...this.current }
  }
}
