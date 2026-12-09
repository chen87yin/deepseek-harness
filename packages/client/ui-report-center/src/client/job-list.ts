/** Pure formatting and URL-safety helpers for report run history. */

import type { MerchantReportArtifact, MerchantReportJsonObject, MerchantShop } from '@deepseek-ai/dsh-merchant-report/types'

/** Whether an artifact URL may be opened by the Client. */
export function safeArtifactUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch (_error: unknown) {
    return false
  }
}

/** Keep only artifacts whose direct download URL uses HTTP(S). */
export function safeArtifacts(
  artifacts: readonly MerchantReportArtifact[],
): readonly MerchantReportArtifact[] {
  return artifacts.filter(artifact => safeArtifactUrl(artifact.downloadUrl))
}

/** Resolve frozen shop IDs to current shop names, retaining unknown IDs. */
export function shopNames(ids: readonly string[], shops: readonly MerchantShop[]): readonly string[] {
  return ids.map(id => shops.find(shop => shop.id === id)?.name ?? id)
}

/** Format frozen parameters as a readable single value for the detail panel. */
export function formatParameterSummary(parameters: MerchantReportJsonObject): string {
  const entries = Object.entries(parameters).map(([key, value]) => {
    const object = objectValue(value)
    if (typeof object?.from === 'string' && typeof object.to === 'string') {
      return `${key}: ${object.from} 至 ${object.to}`
    }
    return `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`
  })
  return entries.join('\n')
}

function objectValue(
  value: import('@deepseek-ai/dsh-merchant-report/types').MerchantReportJsonValue,
): { readonly [key: string]: import('@deepseek-ai/dsh-merchant-report/types').MerchantReportJsonValue } | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as { readonly [key: string]: import('@deepseek-ai/dsh-merchant-report/types').MerchantReportJsonValue }
    : undefined
}
