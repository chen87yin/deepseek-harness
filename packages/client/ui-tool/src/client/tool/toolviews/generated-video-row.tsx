/** generate_video row: request summary plus a replayable generated-video player. */
import type { Context } from '@deepseek-ai/cordis'
import { IconPlayOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ToolCallViewProps } from '../../contract/slots.ts'
import { CONVERSATION_NS as NS } from '../../locale.ts'
import { ToolRow, type ToolRowProps } from '../components/ToolRow.tsx'
import { parsedToolCall } from '../models/raw-tool-call.ts'
import { toolRowModel } from '../models/tool-call-model.ts'

type GeneratedVideoRowProps = ToolCallViewProps & { t: ToolRowProps['t'] }

/**
 * Render one generate_video execution through the shared Tool row.
 * @param props - live or replayed call data and locale.
 * @returns the Tool execution row; the generated video is a separate content node.
 */
export function GeneratedVideoRow(props: GeneratedVideoRowProps) {
  const { toolName, block, cwd, home, useDisclosure, t } = props
  const model = toolRowModel(toolName, block, cwd, home)
  const prompt = parsedToolCall(block)?.args.prompt
  return (
    <ToolRow
      useDisclosure={useDisclosure}
      t={t}
      variant="others"
      toolName={toolName}
      icon={<IconPlayOutlineRegular size={14} />}
      title={t('tool.title.generateVideo')}
      summary={typeof prompt === 'string' && prompt.trim() !== '' ? prompt.trim() : model.summary}
      bodyRaw={model.bodyRaw}
      output={model.output}
      errorSummary={model.errorSummary}
      state={model.state}
      inspect={props.inspect}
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
