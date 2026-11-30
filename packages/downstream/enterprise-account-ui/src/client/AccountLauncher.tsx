/** Enterprise identity launcher and account menu for the Desktop sidebar. */
import { useState } from 'react'
import {
  IconLoadingOutlineRegular, IconUserOutlineMedium, IconWarningTriangleOutlineMedium,
  IconSettingsOutlineMedium, Menu, MenuItemButton, StateDot, Toast, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {
  HostObservable, InjectFace, PropsLocale, PropsRuntime,
} from '@deepseek-ai/dsh-client-ui-slots/client'
import type { EnterpriseAccountNotice } from '@deepseek-ai/dsh-enterprise-account/types'
import type { EnterpriseAccountUiState } from './account-state.ts'
import css from './styles.module.css'

/** Values supplied by the enterprise account Client plugin. */
export interface EnterpriseAccountLauncherInjected {
  readonly hooks: {
    readonly account: HostObservable<EnterpriseAccountUiState>
    readonly notice: HostObservable<EnterpriseAccountNotice | null>
  }
  readonly refresh: () => Promise<void>
  readonly signOut: () => Promise<void>
}

/** Props for the enterprise account sidebar launcher. */
export type EnterpriseAccountLauncherProps =
  PropsRuntime<'settings.launcher'>
  & PropsLocale<'enterprise.account'>
  & InjectFace<EnterpriseAccountLauncherInjected>

function initialOf(displayName: string): string {
  return Array.from(displayName.trim())[0]?.toLocaleUpperCase() ?? ''
}

/**
 * Render the current enterprise identity and its sign-out menu.
 * @param props - sidebar geometry, account state, and account operations.
 * @returns the sidebar launcher.
 */
export function AccountLauncher({
  useAccount, useNotice, wide, settingsShortcut, openSettings, refresh, signOut, t,
}: EnterpriseAccountLauncherProps) {
  const account = useAccount(state => state)
  const notice = useNotice(state => state)
  const [open, setOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [failure, setFailure] = useState(0)
  const [dismissedNotice, setDismissedNotice] = useState<number | null>(null)

  if (account.phase === 'loading') {
    return <div className={`${css.root} ${css.loading}`} data-wide={wide} role="status" aria-label={t('loading')}>
      <span className={css.placeholderAvatar} aria-hidden="true"><StateDot state="ongoing" /></span>
      {wide && <span className={css.loadingText}>{t('loading')}</span>}
    </div>
  }

  if (account.phase === 'failed') {
    return <button type="button" className={css.retry} data-wide={wide}
      aria-label={`${t('failed')}. ${t('retry')}`} onClick={() => { void refresh() }}>
      <span className={css.avatar} aria-hidden="true"><IconWarningTriangleOutlineMedium size={16} /></span>
      {wide && <span className={css.text}>
        <span className={css.name}>{t('failed')}</span>
        <span className={css.tenant}>{t('retry')}</span>
      </span>}
    </button>
  }

  if (account.phase === 'signed-out') return null

  const { profile } = account
  const identity = `${profile.displayName} · ${t('tenant')} ${profile.identity.tenantId}`
  const requestSignOut = async (): Promise<void> => {
    if (signingOut) return
    setOpen(false)
    setSigningOut(true)
    try {
      await signOut()
    } catch (error) {
      console.warn('[enterprise-account-ui] sign-out failed', error)
      setFailure(value => value + 1)
    } finally {
      setSigningOut(false)
    }
  }
  return <div className={css.root} data-wide={wide}>
    {notice !== null && dismissedNotice !== notice.sequence && <Toast key={notice.sequence}
      text={t('renewalUnchanged')}
      icon={<IconWarningTriangleOutlineMedium size={16} />}
      onDone={() => { setDismissedNotice(notice.sequence) }} />}
    {failure > 0 && <Toast key={failure} text={t('signOutFailed')}
      icon={<IconWarningTriangleOutlineMedium size={16} />} onDone={() => { setFailure(0) }} />}
    <Menu open={open} side="top" align="start" portal autoFocus minWidthFromAnchor
      className={css.anchor} listClassName={css.menu}
      anchor={<Tooltip label={identity} disabled={wide}>
        <button type="button" className={css.trigger} data-wide={wide} disabled={signingOut}
          aria-label={signingOut ? t('signingOut') : `${t('menu')}: ${identity}`}
          aria-haspopup="menu" aria-expanded={open} aria-busy={signingOut}
          onClick={() => { setOpen(value => !value) }}>
          <span className={css.avatar} aria-hidden="true">
            {signingOut
              ? <IconLoadingOutlineRegular size={16} className={css.spinner} />
              : initialOf(profile.displayName) || <IconUserOutlineMedium size={16} />}
          </span>
          {wide && <span className={css.text}>
            <span className={css.name}>{signingOut ? t('signingOut') : profile.displayName}</span>
            <span className={css.tenant}>
              {!signingOut && <span className={css.tenantLabel}>{t('tenant')}</span>}
              <span className={css.tenantValue}>
                {signingOut ? t('signingOut') : profile.identity.tenantId}
              </span>
            </span>
          </span>}
        </button>
      </Tooltip>}
      onClose={() => { setOpen(false) }}
    >
      <div className={css.identityDetails} role="presentation">
        <span className={css.detailName}>{profile.displayName}</span>
        <span className={css.detailTenant}>{t('tenant')} {profile.identity.tenantId}</span>
      </div>
      <MenuItemButton icon={<IconSettingsOutlineMedium size={16} />} shortcut={settingsShortcut}
        onSelect={() => { setOpen(false); openSettings() }}>
        {t('settings')}
      </MenuItemButton>
      <MenuItemButton separatorBefore disabled={signingOut} onSelect={() => { void requestSignOut() }}>
        {t('signOut')}
      </MenuItemButton>
    </Menu>
  </div>
}
