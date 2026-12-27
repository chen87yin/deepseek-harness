/* oxlint-disable react-perf/jsx-no-new-function-as-prop */
/** Shared daily collection schedule editor for the multi-shop Settings page. */

import { useState } from 'react'
import {
  Button,
  Input,
  Modal,
  Switch,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ShopManagementCopyKey } from './locales.ts'
import type { CollectionScheduleRecord, SaveCollectionScheduleRequest } from './model.ts'
import css from './ShopManagementPage.module.css'

/** Localized schedule copy and save action. */
export interface CollectionScheduleDialogProps {
  readonly schedule: CollectionScheduleRecord | null
  readonly t: (key: ShopManagementCopyKey) => string
  readonly onSave: (request: SaveCollectionScheduleRequest) => Promise<CollectionScheduleRecord>
  readonly onClose: () => void
}

/**
 * Edit one shared daily collection time and enabled state.
 * @param props - current schedule, localized text, save and close actions.
 * @returns the schedule modal.
 */
export function CollectionScheduleDialog({ schedule, t, onSave, onClose }: CollectionScheduleDialogProps) {
  const timeZone = schedule?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone
  const [enabled, setEnabled] = useState(schedule?.enabled ?? false)
  const [time, setTime] = useState(schedule?.time || '09:00')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)

  const submit = async (): Promise<void> => {
    setSaving(true)
    setError(false)
    try {
      await onSave({ enabled, title: schedule?.title || t('schedule.taskTitle'), time, timeZone })
      onClose()
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      closeLabel={t('schedule.cancel')}
      title={t('schedule.title')}
      description={t('schedule.description')}
      footer={(
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>{t('schedule.cancel')}</Button>
          <Button variant="primary" onClick={() => { void submit() }} disabled={saving}>{t('schedule.save')}</Button>
        </>
      )}
    >
      <div className={css.scheduleEditor}>
        <Switch checked={enabled} onChange={setEnabled} label={t('schedule.enabled')} />
        <label className={css.scheduleField}>
          <span>{t('schedule.time')}</span>
          <Input type="time" value={time} aria-label={t('schedule.time')} onChange={(event) => { setTime(event.target.value) }} />
        </label>
        <p className={css.scheduleZone}>{t('schedule.timeZone')} {timeZone}</p>
        {error && <p className={css.error} role="alert">{t('schedule.saveFailed')}</p>}
      </div>
    </Modal>
  )
}
