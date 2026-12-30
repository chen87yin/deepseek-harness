/** One report run's frozen inputs, failure, downloadable artifacts, and chat handoff. */

import { useCallback, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import {
  Button,
  IconCheckCircleOutlineRegular,
  IconClockOutlineRegular,
  IconCloseOutlineRegular,
  IconDownloadOutlineRegular,
  IconPlusOutlineRegular,
  IconRefreshOutlineRegular,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {
  MerchantReport,
  MerchantReportArtifact,
  MerchantReportJobDetail,
  MerchantShop,
} from '@deepseek-ai/dsh-merchant-report/types'
import {
  formatCopy,
  formatJobDate,
  formatJobDurationLabel,
  formatReportJobTime,
  reportParameterEntries,
} from './copy.ts'
import type { ReportCenterCopyKey } from './locales.ts'
import { jobStatusKey, jobStatusTone, safeArtifacts, shopNames } from './job-list.ts'
import css from './ReportCenterPage.module.css'

/** Inputs for one report run detail. */
export interface JobDetailProps {
  readonly job?: MerchantReportJobDetail | undefined
  readonly report?: MerchantReport | undefined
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

const toneClass = {
  warning: css.stateWarning,
  info: css.stateInfo,
  success: css.stateSuccess,
  danger: css.stateDanger,
  neutral: css.stateNeutral,
} as const

/**
 * Render one report run detail.
 * @param props - run detail, report schema, shops, and actions.
 * @returns the run detail sheet.
 */
export function JobDetail({
  job,
  report,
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
  const [addedKeys, setAddedKeys] = useState<ReadonlySet<string>>(() => new Set())
  const [busyKey, setBusyKey] = useState<string>()
  const [bulkProgress, setBulkProgress] = useState<{ readonly current: number; readonly total: number }>()
  const [notice, setNotice] = useState<string>()
  const [addError, setAddError] = useState<string>()
  const busy = busyKey !== undefined || bulkProgress !== undefined

  const addOne = useCallback((jobId: string, artifact: MerchantReportArtifact): void => {
    if (busy) return
    const key = artifactKey(artifact)
    if (addedKeys.has(key)) {
      setAddError(undefined)
      setNotice(t('artifact.alreadyAdded'))
      return
    }
    setNotice(undefined)
    setAddError(undefined)
    setBusyKey(key)
    void onAddToConversation(jobId, artifact)
      .then((added) => {
        if (added) {
          setAddedKeys(current => new Set(current).add(key))
          return
        }
        setAddError(t('artifact.addFailed'))
      })
      .catch(() => { setAddError(t('artifact.addFailed')) })
      .finally(() => { setBusyKey(undefined) })
  }, [addedKeys, busy, onAddToConversation, t])

  const addAll = useCallback((jobId: string, items: readonly MerchantReportArtifact[]): void => {
    if (busy) return
    const pending = items.filter(artifact => !addedKeys.has(artifactKey(artifact)))
    if (pending.length === 0) {
      setAddError(undefined)
      setNotice(t('artifact.alreadyAdded'))
      return
    }
    const total = items.length
    const initialAdded = total - pending.length
    setNotice(undefined)
    setAddError(undefined)
    setBulkProgress({ current: initialAdded + 1, total })
    void (async () => {
      let addedNow = 0
      for (const artifact of pending) {
        setBulkProgress({ current: initialAdded + addedNow + 1, total })
        let added = false
        try {
          added = await onAddToConversation(jobId, artifact)
        } catch (_error: unknown) {
          added = false
        }
        if (!added) {
          const completed = initialAdded + addedNow
          setAddError(completed === 0
            ? t('artifact.batchFailed')
            : formatCopy(t, 'artifact.bulkPartial', {
              added: String(completed),
              total: String(total),
            }))
          break
        }
        addedNow += 1
        const key = artifactKey(artifact)
        setAddedKeys(current => new Set(current).add(key))
      }
      setBulkProgress(undefined)
    })()
  }, [addedKeys, busy, onAddToConversation, t])

  const locale = document.documentElement.lang === '' ? undefined : document.documentElement.lang
  const parameterEntries = job === undefined ? [] : reportParameterEntries(report, job.parameterValues, t)
  const shopText = job === undefined
    ? t('jobs.timeMissing')
    : shopNames(job.shopIds, shops).join(t('jobs.listSeparator')) || t('jobs.timeMissing')

  return (
    <aside className={css.sheet} aria-label={t('jobs.detailTitle')}>
      <header className={css.sheetHead}>
        <div>
          <div className={css.sheetEyebrow}>
            <span>{t('jobs.eyebrow')}</span>
            <b>{t('jobs.eyebrowMicro')}</b>
          </div>
          <h2 className={css.jobTitle}>{job?.reportName ?? job?.reportId ?? t('jobs.detailTitle')}</h2>
          {job !== undefined && (
            <div className={css.jobSub}>
              <span className={clsx(css.state, toneClass[jobStatusTone(job.status)])}>
                {t(jobStatusKey(job.status))}
              </span>
              <span>{formatCopy(t, 'jobs.submittedAt', {
                date: formatJobDate(job.createdAt, t('jobs.timeMissing'), locale),
              })}</span>
            </div>
          )}
        </div>
        <Tooltip label={t('jobs.close')} side="bottom" portal>
          <Button
            variant="ghost"
            size="sm"
            className={css.iconButton}
            aria-label={t('jobs.close')}
            icon={<IconCloseOutlineRegular size={16} />}
            onClick={onClose}
          />
        </Tooltip>
      </header>

      {job === undefined
        ? (
          <div className={css.sheetBody}>
            {loading && (
              <div className={css.loading} role="status" aria-label={t('list.jobsLoading')}>
                <span /><span /><span />
              </div>
            )}
            {!loading && (
              <>
                <div className={css.errorBox} role="alert">{error ?? t('error.jobs')}</div>
                {onRetryLoad !== undefined && (
                  <Button variant="outline" onClick={onRetryLoad}>{t('action.retry')}</Button>
                )}
              </>
            )}
          </div>
        )
        : (
          <div className={css.sheetBody}>
            <div className={css.jobStats}>
              <div className={css.jobStatsMain}>
                <span>{t('jobs.elapsed')}</span>
                <strong>{formatJobDurationLabel(job.createdAt, job.finishedAt, t)}</strong>
              </div>
              <dl className={css.times}>
                <div>
                  <dt>{t('jobs.submitted')}</dt>
                  <dd><time dateTime={job.createdAt}>{formatReportJobTime(job.createdAt, t('jobs.timeMissing'), locale)}</time></dd>
                </div>
                <div>
                  <dt>{t('jobs.finished')}</dt>
                  <dd>
                    {job.finishedAt === undefined
                      ? <span>{t('jobs.timeMissing')}</span>
                      : <time dateTime={job.finishedAt}>{formatReportJobTime(job.finishedAt, t('jobs.timeMissing'), locale)}</time>}
                  </dd>
                </div>
              </dl>
            </div>

            <div className={css.kv}>
              <div className={css.kvRow}>
                <span className={css.kvLabel}>{t('jobs.jobId')}</span>
                <span className={css.jobIdValue}>{job.id}</span>
              </div>
              <div className={css.kvRow}>
                <span className={css.kvLabel}>{t('jobs.shops')}</span>
                <span>{shopText}</span>
              </div>
              <div className={css.kvRow}>
                <span className={css.kvLabel}>{t('jobs.parameters')}</span>
                {parameterEntries.length === 0
                  ? <span>{t('jobs.timeMissing')}</span>
                  : (
                    <div className={css.paramList}>
                      {parameterEntries.map(entry => (
                        <div key={entry.key} className={css.paramRow}>
                          <span className={css.paramLabel}>{entry.label}</span>
                          <span className={clsx(css.paramValue, entry.mono && css.paramValueMono)}>{entry.value}</span>
                        </div>
                      ))}
                    </div>
                  )}
              </div>
            </div>

            {(job.status === 'FAILED' || job.status === 'CANCELED') && (
              <div className={css.failBox} role="alert">
                <strong>{t(job.status === 'FAILED' ? 'jobs.error' : 'jobs.canceledTitle')}</strong>
                <p>
                  {job.errorMessage ?? job.errorCode ?? t(job.status === 'CANCELED' ? 'jobs.canceledMessage' : 'jobs.failureFallback')}
                </p>
                <Button
                  variant="primary"
                  size="sm"
                  className={css.retryButton}
                  icon={<IconRefreshOutlineRegular size={13} />}
                  onClick={onRetry}
                >
                  {t('jobs.retry')}
                </Button>
              </div>
            )}

            {(job.status === 'QUEUED' || job.status === 'RUNNING') && (
              <div className={css.notice} role="status">
                <IconClockOutlineRegular size={14} />
                <span>{t(job.status === 'QUEUED' ? 'jobs.queuedNotice' : 'jobs.runningNotice')}</span>
              </div>
            )}

            {job.status === 'SUCCEEDED' && (artifacts.length === 0
              ? <p className={css.artFootnote}>{t('jobs.noArtifacts')}</p>
              : (
                <>
                  <ArtifactSection
                    jobId={job.id}
                    artifacts={artifacts}
                    addedKeys={addedKeys}
                    busyKey={busyKey}
                    bulkProgress={bulkProgress}
                    t={t}
                    onDownload={onDownload}
                    onAdd={addOne}
                    onAddAll={addAll}
                  />
                  <p className={css.artFootnote}>{t('artifact.note')}</p>
                </>
              ))}

            {notice !== undefined && <p className={css.notice} role="status">{notice}</p>}
            {addError !== undefined && <div className={css.errorBox} role="alert">{addError}</div>}
          </div>
        )}
    </aside>
  )
}

function ArtifactSection({ jobId, artifacts, addedKeys, busyKey, bulkProgress, t, onDownload, onAdd, onAddAll }: {
  readonly jobId: string
  readonly artifacts: readonly MerchantReportArtifact[]
  readonly addedKeys: ReadonlySet<string>
  readonly busyKey: string | undefined
  readonly bulkProgress: { readonly current: number; readonly total: number } | undefined
  readonly t: (key: ReportCenterCopyKey) => string
  readonly onDownload: (url: string) => void
  readonly onAdd: (jobId: string, artifact: MerchantReportArtifact) => void
  readonly onAddAll: (jobId: string, artifacts: readonly MerchantReportArtifact[]) => void
}): ReactNode {
  const total = artifacts.length
  const addedCount = artifacts.filter(artifact => addedKeys.has(artifactKey(artifact))).length
  const allAdded = addedCount === total
  const bulkBusy = bulkProgress !== undefined
  const busy = busyKey !== undefined || bulkBusy
  const countLabel = addedCount === 0
    ? formatCopy(t, 'jobs.fileCount', { count: String(total) })
    : formatCopy(t, 'jobs.addedCount', { added: String(addedCount), total: String(total) })
  const bulkLabel = bulkProgress !== undefined
    ? formatCopy(t, 'jobs.addAllBusy', {
      current: String(bulkProgress.current),
      total: String(bulkProgress.total),
    })
    : allAdded ? t('jobs.addAllDone') : t('jobs.addAll')
  const bulkAria = bulkProgress !== undefined
    ? formatCopy(t, 'jobs.addAllBusyLabel', {
      current: String(bulkProgress.current),
      total: String(bulkProgress.total),
    })
    : allAdded ? t('jobs.addAllDoneLabel') : t('jobs.addAll')
  const bulkAdd = useCallback((): void => { onAddAll(jobId, artifacts) }, [artifacts, jobId, onAddAll])
  return (
    <>
      <div className={css.artHead}>
        <h3>{t('jobs.artifacts')}</h3>
        <div className={css.artTools}>
          <span className={css.artCount}>{countLabel}</span>
          <button
            type="button"
            className={clsx(css.artAll, allAdded && css.artAllDone, bulkBusy && css.artAllBusy)}
            disabled={busy || allAdded}
            aria-label={bulkAria}
            aria-busy={bulkBusy || undefined}
            onClick={bulkAdd}
          >
            {bulkBusy
              ? <span className={css.spinner} aria-hidden="true" />
              : allAdded
                ? <IconCheckCircleOutlineRegular size={13} />
                : <IconPlusOutlineRegular size={13} />}
            {bulkLabel}
          </button>
        </div>
      </div>
      <div className={css.artifacts}>
        {artifacts.map((artifact) => {
          const key = artifactKey(artifact)
          return (
            <ArtifactRow
              key={key}
              jobId={jobId}
              artifact={artifact}
              added={addedKeys.has(key)}
              adding={busyKey === key}
              busy={busy}
              t={t}
              onDownload={onDownload}
              onAdd={onAdd}
            />
          )
        })}
      </div>
    </>
  )
}

function ArtifactRow({ jobId, artifact, added, adding, busy, t, onDownload, onAdd }: {
  readonly jobId: string
  readonly artifact: MerchantReportArtifact
  readonly added: boolean
  readonly adding: boolean
  readonly busy: boolean
  readonly t: (key: ReportCenterCopyKey) => string
  readonly onDownload: (url: string) => void
  readonly onAdd: (jobId: string, artifact: MerchantReportArtifact) => void
}): ReactNode {
  const badge = fileTypeBadge(artifact.type, t)
  const badgeClass = artifact.type === 'MARKDOWN'
    ? css.fileTypeMd
    : artifact.type === 'JSON' ? css.fileTypeJson : css.fileTypeHtml
  const downloadLabel = formatCopy(t, 'artifact.downloadNamed', { fileName: artifact.fileName })
  const download = useCallback((): void => { onDownload(artifact.downloadUrl) }, [artifact.downloadUrl, onDownload])
  const add = useCallback((): void => { onAdd(jobId, artifact) }, [artifact, jobId, onAdd])
  return (
    <div className={css.artifact}>
      <span className={clsx(css.fileType, badgeClass)}>{badge}</span>
      <div className={css.artifactInfo}>
        <strong>{artifact.fileName}</strong>
        <span>{artifact.type} · {formatBytes(artifact.sizeBytes)}</span>
      </div>
      <div className={css.artifactActions}>
        <Button
          variant="outline"
          size="sm"
          className={clsx(css.addButton, added && css.addButtonAdded)}
          disabled={busy}
          icon={adding
            ? <span className={css.spinner} aria-hidden="true" />
            : added
              ? <IconCheckCircleOutlineRegular size={13} />
              : <IconPlusOutlineRegular size={13} />}
          onClick={add}
        >
          {adding ? t('artifact.adding') : added ? t('artifact.added') : t('artifact.addToChat')}
        </Button>
        <Tooltip label={downloadLabel} side="bottom" portal>
          <Button
            variant="outline"
            size="sm"
            className={css.downloadButton}
            aria-label={downloadLabel}
            icon={<IconDownloadOutlineRegular size={14} />}
            onClick={download}
          />
        </Tooltip>
      </div>
    </div>
  )
}

function artifactKey(artifact: MerchantReportArtifact): string {
  return `${artifact.type}:${artifact.fileName}`
}

function fileTypeBadge(type: string, t: (key: ReportCenterCopyKey) => string): string {
  if (type === 'MARKDOWN') return t('artifact.type.markdown')
  if (type === 'HTML') return t('artifact.type.html')
  if (type === 'JSON') return t('artifact.type.json')
  return type.slice(0, 4).toUpperCase()
}

function formatBytes(value: number): string {
  if (value < 1024) return `${String(value)} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}
