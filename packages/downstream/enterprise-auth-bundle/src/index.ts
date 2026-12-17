/** Stored-session helpers used before the enterprise profile layer is evaluated. */
import { Entry } from '@napi-rs/keyring'
import { enterpriseAccountScopeFromRecord } from '@deepseek-ai/dsh-enterprise-auth-session'

const DEFAULT_SERVICE = 'com.shine-ai.harness.credentials'
const ENTERPRISE_SESSION_ACCOUNT = 'record:enterprise-account/session'

/**
 * Resolve the stored enterprise account scope for profile startup.
 * @param issuer - configured enterprise OIDC issuer.
 * @param clientId - configured OIDC client ID; defaults to the Desktop bundle client.
 * @returns the account scope, or null when no matching enterprise session is stored.
 * @throws Error when the stored record cannot be read or parsed.
 */
export function resolveStoredEnterpriseAccountScope(issuer: string, clientId = 'dsh-desktop'): string | null {
  const serialized = new Entry(DEFAULT_SERVICE, ENTERPRISE_SESSION_ACCOUNT, {
    linux: { store: 'secret-service' },
  }).getPassword()
  if (serialized === null) return null
  let record: unknown
  try {
    record = JSON.parse(serialized)
  } catch (error) {
    throw /* plain-error: Corrupt stored sessions must stop startup before storage roots open. */ new Error('enterprise-auth-bundle: stored enterprise session is not JSON', { cause: error })
  }
  return enterpriseAccountScopeFromRecord(record, issuer, clientId)
}
