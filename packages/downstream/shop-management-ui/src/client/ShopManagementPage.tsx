/* oxlint-disable react-perf/jsx-no-new-function-as-prop */
/** Multi-shop configuration Settings page. */

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  IconClockOutlineRegular,
  IconEditOutlineRegular,
  IconEllipsisOutlineRegular,
  IconPlayOutlineRegular,
  IconPlusOutlineRegular,
  IconTrashOutlineRegular,
  Input,
  Modal,
  Switch,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { ChromeCard } from './ChromeCard.tsx'
import { CollectionScheduleDialog } from './CollectionScheduleDialog.tsx'
import { ShopEditor } from './ShopEditor.tsx'
import type { ShopManagementCopyKey } from './locales.ts'
import type {
  CollectionScheduleRecord,
  SaveCollectionScheduleRequest,
  ShopManagementPageState,
  ShopRecord,
  ShopSaveRequest,
} from './model.ts'
import css from './ShopManagementPage.module.css'

/** Injected page data and actions consumed by the Settings section. */
export interface ShopManagementSectionInjected {
  readonly hooks: { readonly page: SnapshotStore<ShopManagementPageState> }
  enter(): Promise<void>
  saveShop(request: ShopSaveRequest): Promise<ShopRecord>
  deleteShop(id: string): Promise<void>
  startCollection(shopId: string): Promise<void>
  saveSchedule(request: SaveCollectionScheduleRequest): Promise<CollectionScheduleRecord>
  rescanChrome(): Promise<void>
}

/** Composed props supplied by the Settings shell and shop management registration. */
export type ShopManagementSectionProps = PropsRuntime<'settings.section'> & PropsLocale<'settings.multiShop'> & InjectFace<ShopManagementSectionInjected>

/**
 * Render the multi-shop list, transient login states, editor, schedule dialog, Chrome card, and save footer.
 * @param props - bound page hook and settings actions.
 * @returns the Settings section.
 */
export function ShopManagementPage({
  usePage,
  t,
  enter,
  saveShop,
  deleteShop,
  startCollection,
  saveSchedule,
  rescanChrome,
}: ShopManagementSectionProps) {
  const page = usePage(value => value)
  const [tab, setTab] = useState<string>('all')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<ShopRecord | 'new' | null>(null)
  const [deleting, setDeleting] = useState<ShopRecord | null>(null)
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [toggles, setToggles] = useState<Readonly<Record<string, boolean>>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  const [collectionError, setCollectionError] = useState(false)
  const [deleteFailed, setDeleteFailed] = useState(false)

  const initialEnter = useRef(enter)
  useEffect(() => { void initialEnter.current() }, [initialEnter])

  const platforms = useMemo(() => [...new Set(page.shops.map(shop => shop.platformId))], [page.shops])
  const filtered = useMemo(() => page.shops.filter(shop => (tab === 'all' || shop.platformId === tab)
    && [
      shop.shopName,
      shop.loginAccount,
      t(`platform.${shop.platformId}` as ShopManagementCopyKey),
      t(`accountType.${shop.accountTypeId}` as ShopManagementCopyKey),
    ].join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase())), [page.shops, query, tab, t])

  const toggleFor = (shop: ShopRecord): boolean => toggles[shop.id] ?? shop.scheduledCollection
  const dirty = page.shops.some(shop => toggleFor(shop) !== shop.scheduledCollection)

  const saveEditedShop = async (request: ShopSaveRequest): Promise<ShopRecord> => {
    const saved = await saveShop(request)
    if (request.id === undefined) setEditing(null)
    return saved
  }

  const saveAll = async (): Promise<void> => {
    setSaving(true)
    setError(false)
    try {
      await Promise.all(page.shops
        .filter(shop => toggleFor(shop) !== shop.scheduledCollection)
        .map(shop => saveShop({ ...shop, scheduledCollection: toggleFor(shop), categories: shop.categories })))
      setToggles({})
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }

  if (page.status === 'loading') {
    return <section className={css.page} role="status" aria-busy="true">{t('status.loading')}</section>
  }
  if (page.status === 'error') {
    return <section className={css.page} role="alert">{t('page.loadFailed')}</section>
  }
  if (editing !== null) {
    return (
      <ShopEditor
        initial={editing === 'new' ? undefined : editing}
        t={t}
        onSave={saveEditedShop}
        onClose={() => { setEditing(null) }}
      />
    )
  }

  return (
    <section className={css.page}>
      <header className={css.header}>
        <div className={css.heading}>
          <h2 className={css.title}>{t('nav')}</h2>
          <p className={css.intro}>{t('page.intro')}</p>
        </div>
        <Button className={css.headerAction} variant="primary" icon={<IconPlusOutlineRegular />} onClick={() => { setEditing('new') }}>
          {t('page.addAccount')}
        </Button>
      </header>

      <section className={css.scheduleCard}>
        <div className={css.scheduleSummary}>
          <IconClockOutlineRegular />
          <span>{page.schedule?.enabled ? `${page.schedule.time} ${page.schedule.timeZone}` : t('page.allChangesSaved')}</span>
        </div>
        <Button variant="outline" size="sm" onClick={() => { setScheduleOpen(true) }}>{t('page.adjustSchedule')}</Button>
      </section>

      <div className={css.toolbar}>
        <div className={css.tabs} role="tablist" aria-label={t('platform.taobao-tmall')}>
          <button type="button" role="tab" aria-selected={tab === 'all'} className={tab === 'all' ? css.tabActive : css.tab} onClick={() => { setTab('all') }}>{t('page.all')}</button>
          {platforms.map(platform => (
            <button key={platform} type="button" role="tab" aria-selected={tab === platform} className={tab === platform ? css.tabActive : css.tab} onClick={() => { setTab(platform) }}>
              {t(`platform.${platform}` as ShopManagementCopyKey)}
            </button>
          ))}
        </div>
        <Input
          icon={<IconEllipsisOutlineRegular />}
          value={query}
          aria-label={t('page.search')}
          placeholder={t('page.search')}
          onChange={(event) => { setQuery(event.target.value) }}
        />
      </div>

      {filtered.length === 0
        ? (
          <div className={css.empty}>
            <strong>{t('page.emptyTitle')}</strong>
            <span>{t('page.emptyDescription')}</span>
          </div>
        )
        : (
          <div className={css.table} role="table">
            <div className={css.tableHead} role="row">
              <span role="columnheader">{t('page.shopName')}</span>
              <span role="columnheader">{t('page.scheduledCollection')}</span>
              <span role="columnheader">{t('page.loginStatus')}</span>
              <span role="columnheader">{t('page.actions')}</span>
            </div>
            {filtered.map(shop => (
              <div className={css.tableRow} role="row" key={shop.id}>
                <span role="cell" className={css.shopName}>
                  <strong>{shop.shopName}</strong>
                  <span>{shop.loginAccount}</span>
                </span>
                <span role="cell">
                  <Switch checked={toggleFor(shop)} onChange={(next) => { setToggles(current => ({ ...current, [shop.id]: next })) }} label={t('page.scheduledCollection')} />
                </span>
                <span role="cell" className={css.status}>{t(`status.${page.loginStatuses[shop.id] ?? 'loading'}`)}</span>
                <span role="cell" className={css.actions}>
                  <Button size="sm" icon={<IconPlayOutlineRegular />} aria-label={t('page.immediateCollection')} disabled={!toggleFor(shop)}
                    onClick={() => {
                      setCollectionError(false)
                      void startCollection(shop.id).catch(() => { setCollectionError(true) })
                    }} />
                  <Button size="sm" icon={<IconEditOutlineRegular />} aria-label={t('page.edit')} onClick={() => { setEditing(shop) }} />
                  <Button size="sm" icon={<IconTrashOutlineRegular />} aria-label={t('page.delete')} onClick={() => { setDeleting(shop) }} />
                </span>
              </div>
            ))}
          </div>
        )}

      <ChromeCard chrome={page.chrome} t={t} onRescan={rescanChrome} />

      <footer className={css.footer}>
        <span>{collectionError ? t('page.collectionFailed') : error ? t('page.saveFailed') : dirty ? t('page.unsavedChanges') : t('page.allChangesSaved')}</span>
        <Button variant="primary" disabled={!dirty || saving} onClick={() => { void saveAll() }}>{t('page.saveSettings')}</Button>
      </footer>

      {scheduleOpen && (
        <CollectionScheduleDialog
          schedule={page.schedule}
          t={t}
          onSave={saveSchedule}
          onClose={() => { setScheduleOpen(false) }}
        />
      )}
      <Modal
        open={deleting !== null}
        onClose={() => { setDeleteFailed(false); setDeleting(null) }}
        closeLabel={t('editor.cancel')}
        title={t('delete.title')}
        description={deleteFailed ? t('delete.failed') : t('delete.message')}
        footer={(
          <>
            <Button variant="outline" onClick={() => { setDeleteFailed(false); setDeleting(null) }}>{t('editor.cancel')}</Button>
            <Button variant="primary" onClick={() => {
              if (deleting === null) return
              setDeleteFailed(false)
              void deleteShop(deleting.id)
                .then(() => { setDeleting(null) })
                .catch(() => { setDeleteFailed(true) })
            }}>{t('delete.confirm')}</Button>
          </>
        )}
      />
    </section>
  )
}
