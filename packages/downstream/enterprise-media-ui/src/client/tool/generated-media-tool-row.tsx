/** Compact downstream-owned Tool row for generated-media calls. */
import type { ReactNode } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import css from './GeneratedMediaToolRow.module.css'

type ToolBlock = ToolCallViewProps['block']

function parsedArgs(block: ToolBlock): { readonly name: string; readonly argsRaw: string } | undefined {
  if (!('kind' in block) && block.phase === 'preparing') return undefined
  const call = 'kind' in block ? block.call : block
  return call === null ? undefined : { name: call.name, argsRaw: call.argsRaw }
}

function promptOf(block: ToolBlock): string | undefined {
  const raw = parsedArgs(block)?.argsRaw
  if (raw === undefined) return undefined
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null || !('prompt' in value)) return undefined
    return typeof value.prompt === 'string' && value.prompt.trim() !== '' ? value.prompt.trim() : undefined
  } catch {
    return undefined
  }
}

function outputOf(block: ToolBlock): string | undefined {
  if (!('content' in block)) return undefined
  const output = block.content.map(part => part.type === 'text' ? part.text : JSON.stringify(part, null, 2)).join('\n')
  return output === '' ? undefined : output
}

/**
 * Render one generated-image or generated-video call without importing another plugin's values.
 * @param props - call stage, title, icon, and locale.
 * @returns the compact expandable Tool row.
 */
export function GeneratedMediaToolRow({
  block, icon, title, toolName, t,
}: ToolCallViewProps & { readonly icon: ReactNode; readonly title: string } & PropsLocale<'enterprise.media'>) {
  const call = parsedArgs(block)
  const prompt = promptOf(block)
  const output = outputOf(block)
  let state: 'preparing' | 'error' | 'ok' | 'running'
  if (!('kind' in block) && block.phase === 'preparing') state = 'preparing'
  else if ('content' in block) state = block.isError ? 'error' : 'ok'
  else state = 'running'
  const expandable = call !== undefined || output !== undefined
  return (
    <details className={css.root} data-state={state} data-tool={toolName} aria-label={title}>
      <summary className={css.summary}>
        <span className={css.icon} aria-hidden="true">{icon}</span>
        <span className={css.title}>{title}</span>
        {prompt === undefined ? null : <span className={css.prompt}>{prompt}</span>}
      </summary>
      {expandable && (
        <div className={css.body}>
          {call === undefined ? null : (
            <>
              <div className={css.label}>{t('tool.arguments')}</div>
              <pre>{call.argsRaw}</pre>
            </>
          )}
          {output === undefined ? null : (
            <>
              <div className={css.label}>{t('tool.output')}</div>
              <pre>{output}</pre>
            </>
          )}
        </div>
      )}
    </details>
  )
}
