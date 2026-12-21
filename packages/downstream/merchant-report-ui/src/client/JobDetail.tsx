/** One report run's frozen inputs, failure, and downloadable artifacts. */

import { useCallback, useState, type ReactNode } from 'react'
import {
  Button,
  IconCloseOutlineRegular,
  IconDownloadOutlineRegular,
  IconPlusOutlineRegular,
  Tag,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {
  MerchantReportArtifact,
  MerchantReportJobDetail,
  MerchantShop,
} from '@deepseek-ai/dsh-merchant-report/types'
import { formatJobTime, formatParameterSummary, jobStatusKey, jobStatusTone, safeArtifacts, shopNames } from './job-list.ts'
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
  readonly onAddToConversation: (jobId: string, artifact: MerchantReportArtifact) => Promise<boolean>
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
  onAddToConversation,
}: JobDetailProps): ReactNode {
  const artifacts = job === undefined ? [] : safeArtifacts(job.artifacts)
  const [addFailed, setAddFailed] = useState(false)
  const [adding, setAdding] = useState(false)
  const addToConversation = useCallback((jobId: string, artifact: MerchantReportArtifact): void => {
    if (adding) return
    setAddFailed(false)
    setAdding(true)
    void onAddToConversation(jobId, artifact)
      .then((added) => { if (!added) setAddFailed(true) })
      .catch(() => { setAddFailed(true) })
      .finally(() => { setAdding(false) })
  }, [adding, onAddToConversation])
  return <aside className={css.detail} aria-label={t('jobs.detailTitle')}>
    <div className={css.detailHeader}>
      <div className={css.detailTitleGroup}>
        <h2>{job?.reportName ?? job?.reportId ?? t('jobs.detailTitle')}</h2>
        {job !== undefined && <Tag tone={jobStatusTone(job.status)}>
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
        <dt>{t('jobs.createdAt')}</dt><dd><time dateTime={job.createdAt}>{formatJobTime(
          job.createdAt,
          t('jobs.timeMissing'),
          document.documentElement.lang === '' ? undefined : document.documentElement.lang,
        )}</time></dd>
        <dt>{t('jobs.finishedAt')}</dt><dd>{formatJobTime(
          job.finishedAt,
          t('jobs.timeMissing'),
          document.documentElement.lang === '' ? undefined : document.documentElement.lang,
        )}</dd>
        <dt>{t('jobs.shops')}</dt><dd>{shopNames(job.shopIds, shops).join(t('jobs.listSeparator'))}</dd>
        <dt>{t('jobs.parameters')}</dt><dd className={css.preLine}>{formatParameterSummary(job.parameterValues, {
          entry: t('jobs.parameterEntry'),
          range: t('jobs.parameterRange'),
        })}</dd>
      </dl>

      {(job.status === 'FAILED' || job.status === 'CANCELED') && <>
        <div className={css.sectionLabel}>{t('jobs.error')}</div>
        <div className={css.error} role="alert">{job.errorMessage ?? job.errorCode ?? t('error.jobs')}</div>
        <Button variant="outline" className={css.retryButton} onClick={onRetry}>{t('jobs.retry')}</Button>
      </>}

      {job.status === 'SUCCEEDED' && <>
        <div className={css.sectionLabel}>{t('jobs.artifacts')}</div>
        <div className={css.artifactList}>
          {artifacts.map(artifact => <ArtifactRow
            key={`${artifact.type}:${artifact.fileName}`}
            jobId={job.id}
            artifact={artifact}
            label={t('artifact.download')}
            addLabel={t('artifact.addToChat')}
            addDisabled={adding}
            onDownload={onDownload}
            onAddToConversation={addToConversation}
          />)}
        </div>
        {addFailed && <div className={css.error} role="alert">{t('artifact.addFailed')}</div>}
      </>}

      {loading && <div className={css.loading} role="status" aria-label={t('list.jobsLoading')}>
        <span /><span /><span />
      </div>}
    </>}
  </aside>
}

function ArtifactRow({ jobId, artifact, label, addLabel, addDisabled, onDownload, onAddToConversation }: {
  readonly jobId: string
  readonly artifact: MerchantReportArtifact
  readonly label: string
  readonly addLabel: string
  readonly addDisabled: boolean
  readonly onDownload: (url: string) => void
  readonly onAddToConversation: (jobId: string, artifact: MerchantReportArtifact) => void
}): ReactNode {
  const download = useCallback((): void => { onDownload(artifact.downloadUrl) }, [artifact.downloadUrl, onDownload])
  const add = useCallback((): void => { onAddToConversation(jobId, artifact) }, [artifact, jobId, onAddToConversation])
  return <div className={css.artifact}>
    <div>
      <strong>{artifact.fileName}</strong>
      <span>{artifact.type} · {formatBytes(artifact.sizeBytes)}</span>
    </div>
    <span className={css.artifactActions}>
      <Button
        variant="outline"
        size="sm"
        disabled={addDisabled}
        icon={<IconPlusOutlineRegular size={13} />}
        onClick={add}
      >
        {addLabel}
      </Button>
      <Button
        variant="outline"
        size="sm"
        aria-label={label}
        icon={<IconDownloadOutlineRegular size={14} />}
        onClick={download}
      />
    </span>
  </div>
}

function formatBytes(value: number): string {
  if (value < 1024) return `${String(value)} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}
