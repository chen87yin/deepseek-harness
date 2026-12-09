/** Deterministic enterprise-account adapter for the merchant report browser scenario. */

/**
 * Provide the token surface consumed by the merchant report Host plugin.
 * @param ctx - fixture plugin context.
 */
export function apply(ctx) {
  const grant = {
    resolveAccessTokenForOrigin: async origin => ({
      accessToken: 'report-test-token',
      accessTokenExpiresAt: Date.now() + 60_000,
      userId: 'report-test-user',
      tenantId: 'report-test-tenant',
      origin,
    }),
    renewAccessTokenForOrigin: async origin => ({
      accessToken: 'report-test-token-renewed',
      accessTokenExpiresAt: Date.now() + 60_000,
      userId: 'report-test-user',
      tenantId: 'report-test-tenant',
      origin,
    }),
  }
  ctx.provide('enterpriseAccount', grant)
}
