/** Merchant report catalog and run-history Client plugin. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type {} from '@deepseek-ai/dsh-merchant-report/remote'
import { en, NS, zh } from './locales.ts'
import { ReportCenterIcon } from './ReportCenterIcon.tsx'
import { ReportCenterPage, type ReportCenterInjected } from './ReportCenterPage.tsx'
import { ReportCenterModel } from './report-center-model.ts'

/** Stable sidebar and main-panel identity. */
const PANEL_ID = 'report-center'

/** Services required before the report page registers. */
export const inject = ['slots', 'locale', 'remote', 'remote.merchantReport', 'uiWorkspace', 'layout']

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Merchant report center copy. */
    reportCenter: keyof typeof en
  }
}

/**
 * Register the report center's sidebar entry and main page.
 * @param ctx - browser context with slots, locale, and the merchant report Remote.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'report-center: dictionaries')
  const model = new ReportCenterModel(ctx.remote.merchantReport)
  const t = ctx.locale.bind(NS)
  const onEnter = async (): Promise<void> => {
    await Promise.all([
      model.refreshCatalog(),
      model.refreshShops(),
      model.refreshJobs({}),
    ])
  }

  const injected = (): ReportCenterInjected => ({
    hooks: { catalog: model.catalog, jobs: model.jobs, shops: model.shops },
    onRefresh: () => model.refreshCatalog(),
    onEnter,
    onSelectReport: () => undefined,
    onSelectJob: () => undefined,
    onToggleUsed: async (id, selected) => { await model.setReportSelected(id, selected) },
    onCloseDetail: () => undefined,
    onOpenLatestJob: () => undefined,
    onSubmit: request => model.submitJob(request),
    onSubmitted: () => undefined,
    onLoadJobs: request => model.refreshJobs(request),
    onLoadJob: id => model.loadJob(id),
    onRetryJob: () => undefined,
    onDownload: (url) => { globalThis.open(url, '_blank', 'noopener,noreferrer') },
    onCreateByChat: () => {
      ctx.uiWorkspace.startSession(undefined, {
        prompt: t('create.chatPrompt'),
        whenDraftExists: 'append',
      })
    },
    onCreateBySchedule: () => {
      if (!ctx.slots.entries('main').some(entry => entry.options.key === 'schedules')) return
      ctx.layout.selectPanel('schedules' as MainPanelId)
    },
  })

  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_ID,
    locale: NS,
    inject: injected,
  }, ReportCenterPage))
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 20,
    locale: NS,
    label: () => t('panel'),
  }, ReportCenterIcon))
}
