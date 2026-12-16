/** Report workspace input validation and fixed artifact inspection. */

import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { BridgeError } from './error.ts'
import { containedPath } from './paths.ts'
import type { BridgeReportArtifact } from './protocol.ts'

const ARTIFACTS = [
  { type: 'HTML', file: 'report.html', contentType: 'text/html' },
  { type: 'MARKDOWN', file: 'data.md', contentType: 'text/markdown' },
  { type: 'JSON', file: 'data.json', contentType: 'application/json' },
] as const

async function digest(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path) as AsyncIterable<Buffer>) hash.update(chunk)
  return hash.digest('hex')
}

/**
 * Require every caller-provided input needed by the report-generation skill.
 * @param workspace - canonical report workspace directory.
 */
export async function validateWorkspaceInputs(workspace: string): Promise<void> {
  try {
    await containedPath(workspace, join(workspace, 'input.json'), 'file')
    await containedPath(workspace, join(workspace, 'parameters.json'), 'file')
    await containedPath(workspace, join(workspace, 'modules'), 'directory')
  } catch (error) {
    throw new BridgeError('INVALID_WORKSPACE', { cause: error })
  }
}

/**
 * Verify and describe the three fixed files produced under the workspace output directory.
 * @param workspace - report workspace directory.
 * @returns HTML, Markdown, and JSON metadata in the public response order.
 */
export async function collectArtifacts(workspace: string): Promise<BridgeReportArtifact[]> {
  try {
    const output = await containedPath(workspace, join(workspace, 'output'), 'directory')
    const artifacts: BridgeReportArtifact[] = []
    for (const artifact of ARTIFACTS) {
      const target = await containedPath(output, join(output, artifact.file), 'file')
      const info = await stat(target)
      artifacts.push({
        type: artifact.type,
        path: `output/${artifact.file}`,
        contentType: artifact.contentType,
        sizeBytes: info.size,
        sha256: await digest(target),
      })
    }
    return artifacts
  } catch (error) {
    throw new BridgeError('REPORT_GENERATION_FAILED', { cause: error })
  }
}
