/** Validated limits for the authenticated generated-media route. */
import Schema from '@deepseek-ai/schemastery'

/** Maximum bytes returned by the enterprise media service. */
export interface Config {
  /** Largest generated video the authenticated route will serve, in bytes. */
  maxBytes: number
}

/** Runtime schema for enterprise generated-media limits. */
export const Config = Schema.object({
  maxBytes: Schema.number().min(1).default(50 * 1024 * 1024),
})
