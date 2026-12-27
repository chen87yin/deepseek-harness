/* oxlint-disable react-perf/jsx-no-new-function-as-prop */
/** Add/edit form for one non-secret multi-shop account. */

import { useState, type SyntheticEvent } from 'react'
import {
  Button,
  Checkbox,
  IconChevronDownOutlineRegular,
  Input,
  Menu,
  Switch,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ShopManagementCopyKey } from './locales.ts'
import type { ShopRecord, ShopSaveRequest } from './model.ts'
import css from './ShopManagementPage.module.css'

const PLATFORM_IDS = ['taobao-tmall', 'douyin', 'jd', 'pinduoduo'] as const
const CATEGORY_IDS = [
  'trade-customer',
  'traffic-conversion',
  'advertising-marketing',
  'product-sales',
  'after-sales-service',
] as const

/** Localized copy and save/cancel actions used by the shop editor. */
export interface ShopEditorProps {
  readonly initial?: ShopRecord | undefined
  readonly t: (key: ShopManagementCopyKey) => string
  readonly onSave: (request: ShopSaveRequest) => Promise<ShopRecord>
  readonly onClose: () => void
}

/**
 * Create or replace one shop configuration without persisting its password in page state.
 * @param props - existing record, localized text, save and close actions.
 * @returns the shop editor.
 */
export function ShopEditor({ initial, t, onSave, onClose }: ShopEditorProps) {
  const [platformId, setPlatformId] = useState<string>(initial?.platformId ?? PLATFORM_IDS[0])
  const [accountTypeId, setAccountTypeId] = useState<string>(initial?.accountTypeId ?? 'merchant')
  const [shopName, setShopName] = useState(initial?.shopName ?? '')
  const [loginAccount, setLoginAccount] = useState(initial?.loginAccount ?? '')
  const [password, setPassword] = useState('')
  const [categories, setCategories] = useState<readonly string[]>(initial?.categories ?? [...CATEGORY_IDS])
  const [scheduledCollection, setScheduledCollection] = useState(initial?.scheduledCollection ?? false)
  const [platformOpen, setPlatformOpen] = useState(false)
  const [accountTypeOpen, setAccountTypeOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)

  const toggleCategory = (id: string, checked: boolean): void => {
    setCategories(current => checked ? [...current, id] : current.filter(value => value !== id))
    setError(false)
  }

  const submit = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (saving) return
    if (shopName.trim() === '' || loginAccount.trim() === '' || (initial === undefined && password.length === 0)) {
      setError(true)
      return
    }
    if (categories.length === 0) {
      setError(true)
      return
    }
    setSaving(true)
    setError(false)
    try {
      await onSave({
        ...initial === undefined ? {} : { id: initial.id },
        platformId,
        accountTypeId,
        shopName: shopName.trim(),
        loginAccount: loginAccount.trim(),
        ...password.length === 0 ? {} : { password },
        categories: [...categories],
        scheduledCollection,
      })
      setPassword('')
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className={css.editor}>
      <header className={css.editorHeader}>
        <h2 className={css.editorTitle}>{initial === undefined ? t('editor.title.create') : t('editor.title.edit')}</h2>
        <Button variant="ghost" size="sm" onClick={onClose}>{t('editor.back')}</Button>
      </header>
      <form className={css.editorForm} onSubmit={(event) => { void submit(event) }}>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('editor.platform')}</span>
          <Menu
            open={platformOpen}
            onClose={() => { setPlatformOpen(false) }}
            items={PLATFORM_IDS.map(id => ({ id, label: t(`platform.${id}` as ShopManagementCopyKey) }))}
            onSelect={(id) => { setPlatformId(id); setPlatformOpen(false) }}
            anchor={<Button
              variant="outline"
              aria-haspopup="listbox"
              aria-expanded={platformOpen}
              onClick={() => { setPlatformOpen(current => !current) }}
            >
              {t(`platform.${platformId}` as ShopManagementCopyKey)}
              <IconChevronDownOutlineRegular size={12} />
            </Button>}
          />
        </label>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('editor.accountType')}</span>
          <Menu
            open={accountTypeOpen}
            onClose={() => { setAccountTypeOpen(false) }}
            items={[{ id: 'merchant', label: t('accountType.merchant') }]}
            onSelect={(id) => { setAccountTypeId(id); setAccountTypeOpen(false) }}
            anchor={<Button
              variant="outline"
              aria-haspopup="listbox"
              aria-expanded={accountTypeOpen}
              onClick={() => { setAccountTypeOpen(current => !current) }}
            >
              {t('accountType.merchant')}
              <IconChevronDownOutlineRegular size={12} />
            </Button>}
          />
        </label>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('editor.shopName')}</span>
          <Input value={shopName} aria-label={t('editor.shopName')} onChange={(event) => { setShopName(event.target.value); setError(false) }} />
        </label>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('editor.loginAccount')}</span>
          <Input value={loginAccount} aria-label={t('editor.loginAccount')} onChange={(event) => { setLoginAccount(event.target.value); setError(false) }} />
        </label>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('editor.password')}</span>
          <Input
            type="password"
            value={password}
            aria-label={t('editor.password')}
            placeholder={initial === undefined ? '' : t('editor.passwordUnchanged')}
            onChange={(event) => { setPassword(event.target.value); setError(false) }}
          />
        </label>
        <fieldset className={css.categoryGroup}>
          <legend className={css.fieldLabel}>{t('editor.categories')}</legend>
          <div className={css.categoryList}>
            {CATEGORY_IDS.map(id => (
              <Checkbox
                key={id}
                label={t(`category.${id}`)}
                checked={categories.includes(id)}
                onChange={(checked) => { toggleCategory(id, checked) }}
              />
            ))}
          </div>
        </fieldset>
        <div className={css.editorSwitch}>
          <Switch checked={scheduledCollection} onChange={setScheduledCollection} label={t('editor.scheduledCollection')} />
          <span>{t('editor.scheduledCollection')}</span>
        </div>
        {error && <p className={css.error} role="alert">{categories.length === 0 ? t('editor.validationCategory') : t('editor.saveFailed')}</p>}
        <div className={css.editorActions}>
          <Button variant="outline" onClick={onClose} disabled={saving}>{t('editor.cancel')}</Button>
          <Button variant="primary" type="submit" disabled={saving}>{t('editor.save')}</Button>
        </div>
      </form>
    </section>
  )
}
