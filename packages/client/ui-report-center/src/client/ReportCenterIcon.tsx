/** Sidebar glyph for the report center panel. */

import type { ReactNode } from 'react'
import { IconDataOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'

/**
 * Render the sidebar report center icon.
 * @param props - sidebar icon size and active state.
 * @returns the report data glyph.
 */
export function ReportCenterIcon({ size }: PropsRuntime<'sidebar.panellist'>): ReactNode {
  return <IconDataOutlineRegular size={size} />
}
