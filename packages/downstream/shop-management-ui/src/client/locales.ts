/** Settings page copy owned by the shop management UI plugin. */

export const NS = 'settings.multiShop'

export const en = {
  nav: 'Multi-shop configuration',
} as const

export const zh = {
  nav: '多店配置',
} as const

/** Dictionary keys supplied to localized registrations. */
export type ShopManagementCopyKey = keyof typeof en
