/** Image-generation row for both text generation and conversation-image editing. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { IconSparkleRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import { GeneratedMediaToolRow } from '../generated-media-tool-row.tsx'
import { NS } from '../../locale.ts'

type GeneratedImageRowProps = ToolCallViewProps & PropsLocale<'enterprise.media'>

function editsImage(block: ToolCallViewProps['block']): boolean {
  if (!('kind' in block) && block.phase === 'preparing') return false
  const call = 'kind' in block ? block.call : block
  if (call === null) return false
  try {
    const value: unknown = JSON.parse(call.argsRaw)
    return typeof value === 'object' && value !== null && 'sourcePosition' in value
  } catch {
    return false
  }
}

/**
 * Render one generated-image execution through the shared Tool row.
 * @param props - live or replayed call data and locale.
 * @returns the Tool execution row; the generated image is a separate content node.
 */
export function GeneratedImageRow(props: GeneratedImageRowProps) {
  const { block, t } = props
  return (
    <GeneratedMediaToolRow
      {...props}
      icon={<IconSparkleRegular size={14} />}
      title={t(editsImage(block) ? 'tool.title.editImage' : 'tool.title.generateImage')}
      t={t}
    />
  )
}

/** Register the generated-image row and its independent gallery slot. */
export const generatedImageToolview = {
  name: 'generated-image-toolview',
  inject: ['slots'],
  /**
   * Claim the generate_image keyed view.
   * @param ctx - client plugin context that owns the slot registration.
   */
  apply(ctx: Context): void {
    ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
      name: 'tool.call.toolview',
      key: 'generate_image',
      locale: NS,
    }, GeneratedImageRow))
  },
}
