/** Stored-session helpers used before the enterprise profile layer is evaluated. */
import { credentialKey } from '@deepseek-ai/dsh-credentials'
import { readCredentialRecordSync } from '@deepseek-ai/dsh-credentials-keyring'
import { enterpriseAccountScopeFromRecord } from '@deepseek-ai/dsh-enterprise-account'

const ENTERPRISE_SESSION_KEY = credentialKey('enterprise-account', 'session')

/**
 * Resolve the stored enterprise account scope for profile startup.
 * @param issuer - configured enterprise OIDC issuer.
 * @param clientId - configured OIDC client ID; defaults to the Desktop bundle client.
 * @returns the account scope, or null when no matching enterprise session is stored.
 * @throws Error when the stored record cannot be read or parsed.
 */
export function resolveStoredEnterpriseAccountScope(issuer: string, clientId = 'dsh-desktop'): string | null {
  const record = readCredentialRecordSync(ENTERPRISE_SESSION_KEY)
  return enterpriseAccountScopeFromRecord(record, issuer, clientId)
}
