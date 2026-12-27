/* oxlint-disable react-perf/jsx-no-new-function-as-prop */
/** Read-only Google Chrome discovery card for the multi-shop Settings page. */

import { Button, IconRefreshOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ShopManagementCopyKey } from './locales.ts'
import type { ChromeDetectionResult } from './model.ts'
import css from './ShopManagementPage.module.css'

/** Localized copy and rescan action used by the Chrome card. */
export interface ChromeCardProps {
  readonly chrome: ChromeDetectionResult
  readonly t: (key: ShopManagementCopyKey) => string
  readonly onRescan: () => Promise<void>
}

/**
 * Show whether Google Chrome is installed, its version, and one explicit rescan action.
 * @param props - detection result, localized text, and rescan action.
 * @returns the browser card.
 */
export function ChromeCard({ chrome, t, onRescan }: ChromeCardProps) {
  return (
    <section className={css.chromeCard} aria-label={t('chrome.title')}>
      <div className={css.chromeIdentity}>
        <strong className={css.chromeName}>{t('chrome.name')}</strong>
        <span className={css.chromeState}>{chrome.installed ? t('chrome.installed') : t('chrome.missing')}</span>
      </div>
      {chrome.installed && <span className={css.chromeVersion}>{t('chrome.version')} <span>{chrome.version}</span></span>}
      <Button variant="outline" size="sm" icon={<IconRefreshOutlineRegular />} onClick={() => { void onRescan() }}>
        {t('chrome.rescan')}
      </Button>
    </section>
  )
}
