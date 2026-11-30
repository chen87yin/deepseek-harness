/** generate_video row: request summary plus a replayable generated-video player. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { IconPlayOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import { GeneratedMediaToolRow } from '../generated-media-tool-row.tsx'
import { NS } from '../../locale.ts'

type GeneratedVideoRowProps = ToolCallViewProps & PropsLocale<'enterprise.media'>

/**
 * Render one generate_video execution through the shared Tool row.
 * @param props - live or replayed call data and locale.
 * @returns the Tool execution row; the generated video is a separate content node.
 */
export function GeneratedVideoRow(props: GeneratedVideoRowProps) {
  const { t } = props
  return (
    <GeneratedMediaToolRow
      {...props}
      icon={<IconPlayOutlineRegular size={14} />}
      title={t('tool.title.generateVideo')}
      t={t}
    />
  )
}

/** Register the generated-video row and its independent player slot. */
export const generatedVideoToolview = {
  name: 'generated-video-toolview',
  inject: ['slots'],
  /**
   * Claim the generate_video keyed view.
   * @param ctx - client plugin context that owns the slot registration.
   */
  apply(ctx: Context): void {
    ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
      name: 'tool.call.toolview',
      key: 'generate_video',
      locale: NS,
    }, GeneratedVideoRow))
  },
}
