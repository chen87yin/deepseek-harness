/** One report run's frozen inputs, failure, and downloadable artifacts. */

import { useCallback, type ReactNode } from 'react'
import {
  Button,
  IconCloseOutlineRegular,
  IconDownloadOutlineRegular,
  Tag,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {
  MerchantReportArtifact,
  MerchantReportJobDetail,
  MerchantShop,
} from '@deepseek-ai/dsh-merchant-report/types'
import { formatParameterSummary, jobStatusKey, safeArtifacts, shopNames } from './job-list.ts'
import type { ReportCenterCopyKey } from './locales.ts'
import css from './ReportCenterPage.module.css'

/** Inputs for one report run detail. */
export interface JobDetailProps {
  readonly job?: MerchantReportJobDetail | undefined
  readonly shops: readonly MerchantShop[]
  readonly t: (key: ReportCenterCopyKey) => string
  readonly loading: boolean
  readonly error?: string | undefined
  readonly onClose: () => void
  readonly onRetryLoad?: (() => void) | undefined
  readonly onRetry: () => void
  readonly onDownload: (url: string) => void
}

/** Render one report run detail. */
export function JobDetail({
  job,
  shops,
  t,
  loading,
  error,
  onClose,
  onRetryLoad,
  onRetry,
  onDownload,
}: JobDetailProps): ReactNode {
  const artifacts = job === undefined ? [] : safeArtifacts(job.artifacts)
  return <aside className={css.detail} aria-label={t('jobs.detailTitle')}>
    <div className={css.detailHeader}>
      <div className={css.detailTitleGroup}>
        <h2>{job?.reportName ?? job?.reportId ?? t('jobs.detailTitle')}</h2>
        {job !== undefined && <Tag tone={job.status === 'SUCCEEDED' ? 'success' : job.status === 'FAILED' ? 'danger' : 'info'}>
          {t(jobStatusKey(job.status))}
        </Tag>}
      </div>
      <Tooltip label={t('jobs.close')} side="bottom" portal>
        <Button
          variant="ghost"
          size="sm"
          aria-label={t('jobs.close')}
          icon={<IconCloseOutlineRegular size={15} />}
          onClick={onClose}
        />
      </Tooltip>
    </div>

    {job === undefined ? <>
      {loading && <div className={css.loading} role="status" aria-label={t('list.jobsLoading')}>
        <span /><span /><span />
      </div>}
      {!loading && <>
        <div className={css.error} role="alert">{error ?? t('error.jobs')}</div>
        {onRetryLoad !== undefined && <Button variant="outline" onClick={onRetryLoad}>{t('action.retry')}</Button>}
      </>}
    </> : <>
      <dl className={css.runMetadata}>
        <dt>{t('jobs.createdAt')}</dt><dd>{job.createdAt}</dd>
        <dt>{t('jobs.finishedAt')}</dt><dd>{job.finishedAt ?? '—'}</dd>
        <dt>{t('jobs.shops')}</dt><dd>{shopNames(job.shopIds, shops).join(t('jobs.listSeparator'))}</dd>
        <dt>{t('jobs.parameters')}</dt><dd className={css.preLine}>{formatParameterSummary(job.parameterValues, {
          entry: t('jobs.parameterEntry'),
          range: t('jobs.parameterRange'),
        })}</dd>
      </dl>

      {job.status === 'FAILED' && <>
        <div className={css.sectionLabel}>{t('jobs.error')}</div>
        <div className={css.error} role="alert">{job.errorMessage ?? job.errorCode ?? t('error.jobs')}</div>
        <Button variant="outline" className={css.retryButton} onClick={onRetry}>{t('jobs.retry')}</Button>
      </>}

      {job.status === 'SUCCEEDED' && <>
        <div className={css.sectionLabel}>{t('jobs.artifacts')}</div>
        <div className={css.artifactList}>
          {artifacts.map(artifact => <ArtifactRow
            key={`${artifact.type}:${artifact.fileName}`}
            artifact={artifact}
            label={t('artifact.download')}
            onDownload={onDownload}
          />)}
        </div>
      </>}

      {loading && <div className={css.loading} role="status" aria-label={t('list.jobsLoading')}>
        <span /><span /><span />
      </div>}
    </>}
  </aside>
}

function ArtifactRow({ artifact, label, onDownload }: {
  readonly artifact: MerchantReportArtifact
  readonly label: string
  readonly onDownload: (url: string) => void
}): ReactNode {
  const download = useCallback((): void => { onDownload(artifact.downloadUrl) }, [artifact.downloadUrl, onDownload])
  return <div className={css.artifact}>
    <div>
      <strong>{artifact.fileName}</strong>
      <span>{artifact.type} · {formatBytes(artifact.sizeBytes)}</span>
    </div>
    <Button
      variant="outline"
      size="sm"
      aria-label={label}
      icon={<IconDownloadOutlineRegular size={14} />}
      onClick={download}
    />
  </div>
}

function formatBytes(value: number): string {
  if (value < 1024) return `${String(value)} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}
