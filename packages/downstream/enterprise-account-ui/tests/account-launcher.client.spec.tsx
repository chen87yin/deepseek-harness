// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {
  EnterpriseAccountNotice, EnterpriseProfile, EnterpriseUserId, TenantId,
} from '@deepseek-ai/dsh-enterprise-account/types'
import { AccountLauncher, type EnterpriseAccountLauncherProps } from '../src/client/AccountLauncher.tsx'
import { createEnterpriseAccountUi, type EnterpriseAccountUiState } from '../src/client/account-state.ts'
import { enterpriseClientMetadata } from '../src/client/client-metadata.ts'
import type {} from '../src/client/index.ts'

const copy = {
  account: 'Enterprise account',
  menu: 'Enterprise account menu',
  tenant: 'TID',
  settings: 'Settings',
  signOut: 'Sign out',
  signingOut: 'Signing out…',
  signOutFailed: 'Could not sign out. Try again.',
  loading: 'Loading account…',
  failed: 'Account unavailable',
  retry: 'Retry',
  renewalUnchanged: 'Automatic renewal paused because expiry did not advance.',
}
const profile: EnterpriseProfile = {
  identity: {
    issuer: 'https://auth.example.test',
    userId: 'user-1' as EnterpriseUserId,
    tenantId: 'tenant-1' as TenantId,
  },
  displayName: 'OIDC 测试账号',
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/**
 * @param account - current snapshot selected by the framework hook.
 * @param signOut - sign-out operation supplied by the plugin.
 * @param refresh - profile refresh supplied by the plugin.
 * @param wide - whether the sidebar is expanded.
 * @param openSettings - settings navigation supplied by the sidebar.
 * @param notice - optional non-secret account notice.
 * @returns launcher props for the selected sidebar geometry.
 */
function props(
  account: EnterpriseAccountUiState = { phase: 'ready', profile },
  signOut: () => Promise<void> = async () => {},
  refresh: () => Promise<void> = async () => {},
  wide = true,
  openSettings: EnterpriseAccountLauncherProps['openSettings'] = vi.fn(),
  notice: EnterpriseAccountNotice | null = null,
): EnterpriseAccountLauncherProps {
  return {
    ...({} as GlobalStandardProps),
    wide,
    settingsOpen: false,
    openSettings,
    openOnboarding: vi.fn(),
    useAccount: selector => selector(account),
    useNotice: selector => selector(notice),
    refresh,
    signOut,
    t: key => copy[key as keyof typeof copy] ?? key,
  }
}

it('keeps a defined loading snapshot until the first profile read settles', async () => {
  const pending = Promise.withResolvers<{ ok: true; value: EnterpriseProfile | null }>()
  const ui = createEnterpriseAccountUi(() => pending.promise)
  const loading = ui.account.getSnapshot()
  expect(loading).toEqual({ phase: 'loading', profile: null })
  expect(ui.account.getSnapshot()).toBe(loading)

  const refresh = ui.refresh()
  pending.resolve({ ok: true, value: profile })
  await refresh
  expect(ui.account.getSnapshot()).toEqual({ phase: 'ready', profile })
  ui.clear()
  expect(ui.account.getSnapshot()).toEqual({ phase: 'signed-out', profile: null })
})

it('sends the Client build, locale, and east-positive timezone with account requests', () => {
  vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-480)
  expect(enterpriseClientMetadata('zh-CN', '1.2.3')).toEqual({
    version: '1.2.3', locale: 'zh-CN', timezoneOffsetSeconds: 28_800,
  })
  expect(() => enterpriseClientMetadata('en', undefined)).toThrow('client build version')
})

it('keeps a ready profile during a transient refresh failure and retries an initial failure', async () => {
  const reads = [
    { ok: true as const, value: profile },
    { ok: false as const },
    { ok: false as const },
    { ok: true as const, value: profile },
  ]
  const ui = createEnterpriseAccountUi(async () => reads.shift() ?? { ok: false })
  await ui.refresh()
  const ready = ui.account.getSnapshot()
  await ui.refresh()
  expect(ui.account.getSnapshot()).toBe(ready)

  const failed = createEnterpriseAccountUi(async () => ({ ok: false }))
  await failed.refresh()
  expect(failed.account.getSnapshot()).toEqual({ phase: 'failed', profile: null })
  await failed.refresh()
  expect(failed.account.getSnapshot()).toEqual({ phase: 'failed', profile: null })
})

it('renders loading and retry states without dereferencing an absent profile', async () => {
  const view = render(<AccountLauncher {...props({ phase: 'loading', profile: null })} />)
  expect(screen.getByRole('status', { name: copy.loading })).toBeTruthy()

  const refresh = vi.fn(async () => {})
  view.rerender(<AccountLauncher {...props({ phase: 'failed', profile: null }, undefined, refresh)} />)
  const retry = screen.getByRole('button', { name: `${copy.failed}. ${copy.retry}` })
  fireEvent.click(retry)
  expect(refresh).toHaveBeenCalledOnce()
})

it('shows the current identity and offers settings plus current-account sign-out', async () => {
  const signOut = vi.fn(async () => {})
  const openSettings = vi.fn()
  render(<AccountLauncher {...props({ phase: 'ready', profile }, signOut, undefined, true, openSettings)} />)
  const trigger = screen.getByRole('button', { name: `${copy.menu}: OIDC 测试账号 · ${copy.tenant} tenant-1` })
  expect(screen.getByText('OIDC 测试账号')).toBeTruthy()
  expect(screen.getByText('tenant-1')).toBeTruthy()
  expect(trigger.textContent).toContain('OIDC 测试账号')

  fireEvent.click(trigger)
  const menu = screen.getByRole('menu')
  expect(within(menu).getByText('OIDC 测试账号')).toBeTruthy()
  expect(within(menu).getByText(`${copy.tenant} tenant-1`)).toBeTruthy()
  expect(within(menu).getAllByRole('menuitem').map(item => item.textContent)).toEqual([copy.settings, copy.signOut])
  fireEvent.click(within(menu).getByRole('menuitem', { name: copy.settings }))
  expect(openSettings).toHaveBeenCalledOnce()
  expect(screen.queryByRole('menu')).toBeNull()

  fireEvent.click(trigger)
  const reopened = screen.getByRole('menu')
  await act(async () => { fireEvent.click(within(reopened).getByRole('menuitem', { name: copy.signOut })) })
  expect(signOut).toHaveBeenCalledOnce()
})

it('disables the launcher while signing out and prevents duplicate requests', async () => {
  const pending = Promise.withResolvers<undefined>()
  const signOut = vi.fn(() => pending.promise)
  render(<AccountLauncher {...props({ phase: 'ready', profile }, signOut)} />)
  fireEvent.click(screen.getByRole('button', { name: new RegExp(copy.menu) }))
  fireEvent.click(screen.getByRole('menuitem', { name: copy.signOut }))

  const trigger = screen.getByRole('button', { name: copy.signingOut })
  expect(trigger.hasAttribute('disabled')).toBe(true)
  expect(trigger.getAttribute('aria-busy')).toBe('true')
  expect(signOut).toHaveBeenCalledOnce()
  fireEvent.click(trigger)
  expect(signOut).toHaveBeenCalledOnce()

  await act(async () => { pending.resolve(undefined) })
})

it('keeps identity visible and reports a failed sign-out', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const signOut = vi.fn(async () => { throw new Error('offline') })
  render(<AccountLauncher {...props({ phase: 'ready', profile }, signOut)} />)
  fireEvent.click(screen.getByRole('button', { name: new RegExp(copy.menu) }))
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitem', { name: copy.signOut }))
  })

  expect(screen.getByRole('alert').textContent).toContain(copy.signOutFailed)
  expect(screen.getByText('OIDC 测试账号')).toBeTruthy()
})

it('keeps the collapsed launcher compact while preserving an accessible identity', async () => {
  render(<AccountLauncher {...props({ phase: 'ready', profile }, undefined, undefined, false)} />)
  const trigger = screen.getByRole('button', { name: `${copy.menu}: OIDC 测试账号 · ${copy.tenant} tenant-1` })
  expect(trigger.getAttribute('data-wide')).toBe('false')
  expect(trigger.textContent).toBe('O')
  fireEvent.click(trigger)
  expect(screen.getByRole('menu')).toBeTruthy()
})

it('shows a model-gateway renewal pause notice', () => {
  const notice: EnterpriseAccountNotice = {
    kind: 'model-gateway-refresh-paused',
    sequence: 3,
  }
  render(<AccountLauncher {...props(
    { phase: 'ready', profile },
    undefined,
    undefined,
    true,
    vi.fn(),
    notice,
  )} />)

  expect(screen.getByRole('alert').textContent).toContain(copy.renewalUnchanged)
})
