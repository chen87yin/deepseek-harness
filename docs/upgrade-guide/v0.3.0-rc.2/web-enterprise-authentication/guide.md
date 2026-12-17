---
kind: upgrade-guide
description: "The default Web profile now enables enterprise OIDC and merchant reporting and disables built-in DeepSeek account and API-key model routes."
---

# Enterprise authentication and merchant reporting in the default Web profile

English | [中文](guide.zh.md)

## Change

The shipped `web` profile now includes `@deepseek-ai/dsh-enterprise-auth-bundle` and `@deepseek-ai/dsh-merchant-report-bundle` after `@deepseek-ai/dsh-base` and `@deepseek-ai/dsh-web-app`. The enterprise bundle disables the built-in DeepSeek account and API-key model routes, replaces the file credential provider with the OS keyring, and uses the enterprise model gateway. Web reuses a matching Desktop enterprise login and the same account-scoped Session and storage data without opening an OIDC login page. The merchant-report bundle adds the authenticated report center and requires `DSH_MERCHANT_REPORT_API_BASE`.

App-boot automatically migrates an existing Web profile only when its bundle list exactly matches the former `dsh-base` plus `dsh-web-app` default. Custom Web bundle selections remain unchanged and need each desired bundle added explicitly. A running Web process does not watch account changes.

## Migration

1. Restart Web with the same `DSH_HOME`, `DSH_ENTERPRISE_ISSUER`, non-default `DSH_ENTERPRISE_CLIENT_ID`, and `DSH_MERCHANT_REPORT_API_BASE` used by Desktop. Set the deployment-specific values in the launch environment before starting Web.
2. Open `$DSH_HOME/profiles/web/package.json` and inspect `dsh.profile.bundles`. If the list is exactly `["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app"]`, the next launch applies the new default. If the list contains custom bundles, add each missing desired bundle:

   ```sh
   dsh plugin --profile web add @deepseek-ai/dsh-enterprise-auth-bundle
   dsh plugin --profile web add @deepseek-ai/dsh-merchant-report-bundle
   ```

3. Restart Web. Confirm it shows the existing Desktop enterprise account without an OIDC login page, offers the enterprise models, shows the report center, and shows the same Sessions and storage data. Restart Web again after a later Desktop account change.
4. If you must keep the built-in DeepSeek account or API-key model routes, select a custom profile whose bundle list excludes `@deepseek-ai/dsh-enterprise-auth-bundle`. Exclude `@deepseek-ai/dsh-merchant-report-bundle` to hide the report center.
