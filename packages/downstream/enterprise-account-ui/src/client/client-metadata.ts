/** Client identity attached to enterprise account lifecycle requests. */
import type { AccountClientMetadata } from '@deepseek-ai/dsh-enterprise-account/types'

/**
 * Build request metadata from the current Client environment.
 * @param locale - active UI language.
 * @param version - Client build version inlined at build time.
 * @returns metadata carried by enterprise account Remote calls.
 * @throws Error when the build carries no Client version.
 */
export function enterpriseClientMetadata(
  locale: string,
  version: string | undefined,
): AccountClientMetadata {
  if (version === undefined || version === '') throw /* plain-error: A Client build without an inlined version cannot form Remote metadata. */ new Error('enterprise account: client build version is unavailable')
  return {
    version,
    locale,
    timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
  }
}
