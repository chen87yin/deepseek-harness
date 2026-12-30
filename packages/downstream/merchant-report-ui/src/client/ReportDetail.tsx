/** Right-hand detail sheet for one report definition. */

import type { ReactNode } from 'react'
import clsx from 'clsx'
import {
  Button,
  IconChevronRightOutlineRegular,
  IconCloseOutlineRegular,
  Switch,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { MerchantReport } from '@deepseek-ai/dsh-merchant-report/types'
import { formatCopy, parameterKindKey } from './copy.ts'
import type { ReportCenterCopyKey } from './locales.ts'
import { parameterFields } from './parameter-form.ts'
import css from './ReportCenterPage.module.css'

/** Inputs for the report detail sheet. */
export interface ReportDetailProps {
  readonly report: MerchantReport
  readonly t: (key: ReportCenterCopyKey) => string
  readonly pending: boolean
  readonly onToggleUsed: (selected: boolean) => void
  readonly onGenerate: () => void
  readonly onClose: () => void
  readonly position?: number | undefined
  readonly total?: number | undefined
}

/**
 * Render one report's metadata, shared enable state, requirements, and generation entry.
 * @param props - report definition, localized copy, and actions.
 * @returns the report detail sheet.
 */
export function ReportDetail({
  report,
  t,
  pending,
  onToggleUsed,
  onGenerate,
  onClose,
  position = 1,
  total = 1,
}: ReportDetailProps): ReactNode {
  const parameters = parameterFields(report.parameterSchema)
  const enabled = report.selected
  const positionText = String(position).padStart(2, '0')
  const totalText = String(total).padStart(2, '0')
  return (
    <aside className={css.sheet} aria-label={t('detail.title')}>
      <header className={css.sheetHead}>
        <div>
          <div className={css.sheetEyebrow}>
            <span>{t('detail.eyebrow')}</span>
            <b>{t('detail.eyebrowMicro')}</b>
          </div>
          <div className={css.sheetTitleline}>
            <h2 className={css.sheetTitle}>{report.name}</h2>
            <span className={clsx(css.tag, enabled ? css.tagOn : css.tagOff)}>
              {t(enabled ? 'status.used' : 'status.unused')}
            </span>
          </div>
          {report.description !== undefined && <p className={css.sheetDesc}>{report.description}</p>}
        </div>
        <Tooltip label={t('detail.close')} side="bottom" portal>
          <Button
            variant="ghost"
            size="sm"
            className={css.iconButton}
            aria-label={t('detail.close')}
            icon={<IconCloseOutlineRegular size={16} />}
            onClick={onClose}
          />
        </Tooltip>
      </header>

      <div className={css.sheetBody}>
        <section className={clsx(css.enable, !enabled && css.enableOff)}>
          <div>
            <strong>{t(enabled ? 'status.used' : 'status.unused')}</strong>
            <p>{t(enabled ? 'detail.usedHint' : 'detail.unusedHint')}</p>
          </div>
          <Switch
            checked={enabled}
            disabled={pending}
            label={t('detail.useReport')}
            onChange={onToggleUsed}
          />
        </section>

        <section className={css.requires} aria-label={t('detail.requirements')}>
          <div className={css.requiresHead}>
            <h3>{t('detail.requirements')}</h3>
            <span>{formatCopy(t, 'detail.items', {
              position: positionText,
              total: totalText,
              count: String(parameters.length + 1),
            })}</span>
          </div>
          <dl className={css.reqList}>
            <div className={css.reqRow}>
              <dt>{t('form.shops')}</dt>
              <dd>{t('detail.shopRequirement')}</dd>
              <span />
            </div>
            {parameters.map(field => (
              <div key={field.key} className={css.reqRow}>
                <dt>{field.label}</dt>
                <dd>
                  {t(parameterKindKey(field.kind))}
                  {field.description !== undefined && <span className={css.reqHint}>{field.description}</span>}
                </dd>
                <span className={clsx(css.tag, field.required ? css.tagRequired : css.tagOff)}>
                  {t(field.required ? 'detail.required' : 'detail.optional')}
                </span>
              </div>
            ))}
          </dl>
        </section>

        <p className={css.sheetNote}>{t('detail.note')}</p>
      </div>

      <footer className={clsx(css.sheetFoot, css.sheetFootStack)}>
        <Button
          variant="primary"
          className={css.wideButton}
          disabled={!enabled || pending}
          onClick={onGenerate}
        >
          {t('detail.generate')}
          <IconChevronRightOutlineRegular size={14} />
        </Button>
        {!enabled && <p className={css.footnote}>{t('detail.useFirst')}</p>}
      </footer>
    </aside>
  )
}
