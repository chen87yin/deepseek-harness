/** Enterprise account identity and sign-out launcher. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-enterprise-account/remote'
import enterpriseAccountRemote from '@deepseek-ai/dsh-enterprise-account/remote'
import { AccountLauncher, type EnterpriseAccountLauncherInjected } from './AccountLauncher.tsx'
import { createEnterpriseAccountUi } from './account-state.ts'
import { enterpriseClientMetadata } from './client-metadata.ts'

export const inject = ['slots', 'locale', 'remote']

const en = {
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
  renewalUnchanged: 'Automatic model key renewal is paused because bootstrap did not advance the key expiry. Contact an administrator.',
}
const zh = {
  account: '企业账号',
  menu: '企业账号菜单',
  tenant: 'TID',
  settings: '设置',
  signOut: '退出登录',
  signingOut: '正在退出登录…',
  signOutFailed: '无法退出登录，请重试',
  loading: '正在加载账号…',
  failed: '账号不可用',
  retry: '重试',
  renewalUnchanged: '模型 Key 连续未更新，自动续期已暂停。请联系管理员检查模型网关。',
}
type Key = keyof typeof en

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap { 'enterprise.account': Key }
}

function registerEnterpriseAccountUi(ctx: Context): void {
  ctx.effect(() => ctx.locale.register('enterprise.account', { en, zh }), 'enterprise account: dictionaries')
  const accountUi = createEnterpriseAccountUi(
    () => ctx.remote.enterpriseAccount.getProfile(),
    () => ctx.remote.enterpriseAccount.getNotice(),
  )
  ctx.effect(() => {
    void accountUi.refresh()
    const timer = setInterval(() => { void accountUi.refresh() }, 30_000)
    return () => {
      clearInterval(timer)
      accountUi.dispose()
    }
  }, 'enterprise account: profile refresh')
  const signOut = async (): Promise<void> => {
    const result = await ctx.remote.enterpriseAccount.signOut(enterpriseClientMetadata(
      ctx.locale.getSnapshot().active,
      process.env.DSH_CLIENT_VERSION,
    ))
    if (!result.ok) throw result.error
    accountUi.clear()
  }
  ctx.slots.inject('settings.launcher', () => ctx.slots.register({
    name: 'settings.launcher', locale: 'enterprise.account',
    inject: (): EnterpriseAccountLauncherInjected => ({
      hooks: { account: accountUi.account, notice: accountUi.notice },
      refresh: accountUi.refresh,
      signOut,
    }),
  }, AccountLauncher))
}

/**
 * Mount the enterprise Remote contribution before installing its account UI.
 * @param ctx - Client plugin context.
 * @returns disposer for the UI and Remote contribution.
 */
export async function apply(ctx: Context): Promise<() => Promise<void>> {
  const unmountRemote = await ctx.remote.$mount(enterpriseAccountRemote)
  const accountUi = ctx.inject(['remote.enterpriseAccount'], registerEnterpriseAccountUi)
  try {
    await accountUi
  } catch (error) {
    await accountUi.dispose()
    await unmountRemote()
    throw error
  }
  return async () => {
    await accountUi.dispose()
    await unmountRemote()
  }
}
