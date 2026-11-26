/** Image-generation row for both text generation and conversation-image editing. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { IconSparkleRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import { ToolRow, type ToolRowProps } from '@deepseek-ai/dsh-client-ui-tool/src/client/tool/components/ToolRow.tsx'
import { parsedToolCall } from '@deepseek-ai/dsh-client-ui-tool/src/client/tool/models/raw-tool-call.ts'
import { toolRowModel } from '@deepseek-ai/dsh-client-ui-tool/src/client/tool/models/tool-call-model.ts'
import { NS } from '../../locale.ts'

type GeneratedImageRowProps = ToolCallViewProps & { t: PropsLocale<'enterprise.media'>['t'] }

function toolRowTranslate(t: GeneratedImageRowProps['t']): ToolRowProps['t'] {
  return (key, params) => t(key, params)
}

/**
 * Render one generated-image execution through the shared Tool row.
 * @param props - live or replayed call data and locale.
 * @returns the Tool execution row; the generated image is a separate content node.
 */
export function GeneratedImageRow(props: GeneratedImageRowProps) {
  const { toolName, block, cwd, home, useDisclosure, t } = props
  const model = toolRowModel(toolName, block, cwd, home)
  const args = parsedToolCall(block)?.args
  const prompt = args?.prompt
  return (
    <ToolRow
      useDisclosure={useDisclosure}
      t={toolRowTranslate(t)}
      variant="others"
      toolName={toolName}
      icon={<IconSparkleRegular size={14} />}
      title={t(args?.sourcePosition === undefined ? 'tool.title.generateImage' : 'tool.title.editImage')}
      summary={typeof prompt === 'string' && prompt.trim() !== '' ? prompt.trim() : model.summary}
      bodyRaw={model.bodyRaw}
      output={model.output}
      errorSummary={model.errorSummary}
      state={model.state}
      inspect={props.inspect}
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
