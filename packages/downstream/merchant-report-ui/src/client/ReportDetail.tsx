/** Right-hand detail panel for one report sample. */

import type { ReactNode } from 'react'
import {
  Button,
  IconChevronLeftOutlineRegular,
  Switch,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { MerchantReport } from '@deepseek-ai/dsh-merchant-report/types'
import type { ReportCenterCopyKey } from './locales.ts'
import css from './ReportCenterPage.module.css'

/** Inputs for the report detail panel. */
export interface ReportDetailProps {
  readonly report: MerchantReport
  readonly t: (key: ReportCenterCopyKey) => string
  readonly pending: boolean
  readonly onToggleUsed: (selected: boolean) => void
  readonly onGenerate: () => void
  readonly onClose: () => void
}

/** Render report metadata, shared usage state, and generation entry. */
export function ReportDetail({
  report,
  t,
  pending,
  onToggleUsed,
  onGenerate,
  onClose,
}: ReportDetailProps): ReactNode {
  return (
    <aside className={css.detail} aria-label={t('detail.title')}>
      <div className={css.detailHeader}>
        <div className={css.detailTitleGroup}>
          <h2>{report.name}</h2>
          {report.description !== undefined && <p>{report.description}</p>}
        </div>
        <Tooltip label={t('detail.close')} side="bottom" portal>
          <Button
            variant="ghost"
            size="sm"
            className={css.closeDetail}
            aria-label={t('detail.close')}
            icon={<IconChevronLeftOutlineRegular size={16} />}
            onClick={onClose}
          />
        </Tooltip>
      </div>

      <div className={css.usageLine}>
        <div>
          <strong>{t(report.selected ? 'status.used' : 'status.unused')}</strong>
          <span>{t(report.selected ? 'detail.usedHint' : 'detail.unusedHint')}</span>
        </div>
        <Switch
          checked={report.selected}
          disabled={pending}
          label={t('detail.useReport')}
          onChange={onToggleUsed}
        />
      </div>

      <div className={css.detailActions}>
        <Button
          variant="primary"
          disabled={!report.selected || pending}
          onClick={onGenerate}
        >
          {t('detail.generate')}
        </Button>
        {!report.selected && <span className={css.muted}>{t('detail.useFirst')}</span>}
      </div>
    </aside>
  )
}
