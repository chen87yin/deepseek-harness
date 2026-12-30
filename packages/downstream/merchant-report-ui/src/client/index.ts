/** Merchant report catalog and run-history Client plugin. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type { MerchantReport, MerchantReportSessionId } from '@deepseek-ai/dsh-merchant-report/types'
import type {} from '@deepseek-ai/dsh-merchant-report/remote'
import type { ScheduleCatalogEntry, ScheduleCreateRequest } from '@deepseek-ai/dsh-schedule/client'
import { en, NS, zh, type ReportCenterCopyKey } from './locales.ts'
import { ReportCenterIcon } from './ReportCenterIcon.tsx'
import { ReportCenterPage, type ReportCenterInjected } from './ReportCenterPage.tsx'
import { ReportCenterModel } from './report-center-model.ts'
import { parameterFields, type ParameterField } from './parameter-form.ts'

/** Stable sidebar and main-panel identity. */
const PANEL_ID = 'report-center'

/** Services required before the report page registers. */
export const inject = [
  'slots', 'locale', 'remote', 'remote.merchantReport', 'sessions', 'conversation', 'uiWorkspace', 'layout',
]

interface ReportSessionSummary {
  readonly id: MerchantReportSessionId
  readonly retainedBy: { readonly mainView?: number }
}

interface ReportSessions {
  readonly list: {
    getSnapshot(): { readonly byId: Readonly<Record<string, ReportSessionSummary>> }
  }
  binding(id: MerchantReportSessionId): { readonly ctx: object } | undefined
}

interface ReportReferenceInsert {
  readonly source: 'reference'
  readonly ref: string
  readonly label: string
  readonly appearance: 'file'
  readonly clipboardText: string
}

interface ReportInput {
  canInsertReferences(): boolean
  addReferences(references: readonly ReportReferenceInsert[]): boolean
  notify(level: 'info' | 'error', text: string): void
  focus(): void
}

interface ReportConversation {
  readonly input: {
    for(actx: object): ReportInput
  }
}

interface ReportUiWorkspace {
  startSession(
    workspaceId: undefined,
    options: { readonly prompt: string; readonly whenDraftExists: 'append' },
  ): void
}

interface ReportScheduleRemote {
  create(request: ScheduleCreateRequest): Promise<RemoteResult<ScheduleCatalogEntry>>
}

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
    onSubmit: request => model.submitJob(request),
    onSubmitted: () => undefined,
    onLoadJobs: request => model.refreshJobs(request),
    onLoadJob: id => model.loadJob(id),
    onRetryJob: () => undefined,
    onDownload: (url) => { globalThis.open(url, '_blank', 'noopener,noreferrer') },
    onAddToConversation: async (jobId, artifact) => {
      const sessions = ctx.get('sessions') as ReportSessions | undefined
      const conversation = ctx.get('conversation') as ReportConversation | undefined
      if (sessions === undefined || conversation === undefined) return false
      const summary = Object.values(sessions.list.getSnapshot().byId)
        .find(row => (row.retainedBy.mainView ?? 0) > 0)
      if (summary === undefined) return false
      const binding = sessions.binding(summary.id)
      if (binding === undefined) return false
      const input = conversation.input.for(binding.ctx)
      if (!input.canInsertReferences()) {
        input.notify('error', t('artifact.addFailed'))
        return false
      }
      const materialized = await ctx.remote.merchantReport.materializeArtifact({
        sessionId: summary.id,
        jobId,
        artifactType: artifact.type,
        fileName: artifact.fileName,
      })
      if (!materialized.ok) {
        input.notify('error', materialized.error.message)
        return false
      }
      if (!materialized.value.ok) {
        input.notify('error', materialized.value.message)
        return false
      }
      const mention = artifactMention(materialized.value.value.path)
      if (mention === undefined) {
        input.notify('error', t('artifact.addFailed'))
        return false
      }
      const inserted = input.addReferences([{
        source: 'reference',
        ref: mention,
        label: artifact.fileName,
        appearance: 'file',
        clipboardText: mention,
      }])
      if (!inserted) {
        input.notify('error', t('artifact.addFailed'))
        return false
      }
      return true
    },
    onCreateByChat: (report) => {
      const uiWorkspace = ctx.get('uiWorkspace') as ReportUiWorkspace | undefined
      uiWorkspace?.startSession(undefined, {
        prompt: report === undefined
          ? t('create.chatPrompt')
          : reportChatPrompt(report, t),
        whenDraftExists: 'append',
      })
    },
    onCreateSchedule: async (request) => {
      const schedule = ctx.get('remote.schedule') as ReportScheduleRemote | undefined
      if (schedule === undefined) return { ok: false, message: t('schedule.unavailable') }
      let result: RemoteResult<ScheduleCatalogEntry>
      try {
        result = await schedule.create(request)
      } catch (_error: unknown) {
        // A rejected transport call leaves creation unconfirmed; the form keeps the user's values for retry.
        return { ok: false, message: t('schedule.createError') }
      }
      if (!result.ok) return { ok: false, message: result.error.message }
      if (ctx.slots.entries('main').some(entry => entry.options.key === 'schedules')) {
        ctx.layout.selectPanel('schedules' as MainPanelId)
      }
      return { ok: true, scheduleId: result.value.id }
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

function artifactMention(path: string): string | undefined {
  if (/[\u0000-\u001f\u007f-\u009f"]/u.test(path)) return undefined
  return /\s/u.test(path) ? `@"${path}"` : `@${path}`
}

function reportChatPrompt(report: MerchantReport, t: (key: ReportCenterCopyKey) => string): string {
  const fields = parameterFields(report.parameterSchema)
  const lines = [
    t('create.reportPrompt'),
    promptText(t, 'create.prompt.report', { name: report.name, id: report.id }),
  ]
  if (report.description !== undefined) {
    lines.push(promptText(t, 'create.prompt.description', { description: report.description }))
  }
  lines.push(t('create.prompt.parameters'))
  if (fields.length === 0) {
    lines.push(t('create.prompt.none'))
  } else {
    for (const field of fields) {
      const line = promptText(t, 'create.prompt.parameter', {
        label: field.label,
        requirement: t(field.required ? 'create.prompt.required' : 'create.prompt.optional'),
        kind: parameterKindPrompt(field, t),
      })
      lines.push(field.description === undefined ? line : `${line} — ${field.description}`)
    }
  }
  return lines.join('\n')
}

function parameterKindPrompt(field: ParameterField, t: (key: ReportCenterCopyKey) => string): string {
  switch (field.kind) {
    case 'text':
      return t('create.prompt.kind.text')
    case 'integer':
      return t('create.prompt.kind.integer')
    case 'number':
      return t('create.prompt.kind.number')
    case 'date':
      return t('create.prompt.kind.date')
    case 'dateRange':
      return t('create.prompt.kind.dateRange')
    case 'boolean':
      return t('create.prompt.kind.boolean')
    case 'enum':
      return promptText(t, 'create.prompt.kind.enum', { values: field.options?.join(', ') ?? '' })
    case 'json':
      return t('create.prompt.kind.json')
  }
}

function promptText(
  t: (key: ReportCenterCopyKey) => string,
  key: ReportCenterCopyKey,
  values: Readonly<Record<string, string>> = {},
): string {
  return t(key).replace(/\{([a-zA-Z]+)\}/gu, (placeholder, name: string) => values[name] ?? placeholder)
}
