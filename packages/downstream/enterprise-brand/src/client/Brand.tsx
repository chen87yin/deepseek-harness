/** Shihe Jingzhi brand artwork used by the sidebar and blank home. */
import type { HeroBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SidebarBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import markDark from './assets/shihe-mark-dark.svg'
import markLight from './assets/shihe-mark-light.svg'
import type { BrandLocaleKey } from './locales.ts'
import css from './Brand.module.css'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Downstream product-brand copy. */
    'enterprise.brand': BrandLocaleKey
  }
}

function BrandMark({ size, className }: {
  readonly size: number
  readonly className?: string | undefined
}) {
  const frame = className === undefined ? css.frame : `${css.frame} ${className}`
  return <span className={frame} aria-hidden="true">
    <img className={`${css.mark} ${css.lightMark}`} src={markLight} width={size} height={size} alt="" />
    <img className={`${css.mark} ${css.darkMark}`} src={markDark} width={size} height={size} alt="" />
  </span>
}

/**
 * Render the product mark in the sidebar.
 * @param props - requested square edge.
 * @returns the product mark.
 */
export function EnterpriseBrandMark({ size }: SidebarBrandMarkOwnerProps) {
  return <BrandMark size={size} />
}

/**
 * Render the compact product name beside the sidebar mark.
 * @param props - localized brand copy.
 * @returns the Chinese product name.
 */
export function EnterpriseBrandName({ t }: PropsLocale<'enterprise.brand'>) {
  return <span className={css.name}>{t('sidebarName')}</span>
}

/**
 * Render the product mark before the blank-home headline.
 * @param props - requested square edge and host geometry.
 * @returns the product mark.
 */
export function HeroBrandMark({ size, className }: HeroBrandMarkOwnerProps) {
  return <BrandMark size={size} className={className} />
}
