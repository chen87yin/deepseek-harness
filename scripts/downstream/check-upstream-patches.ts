import { execFileSync } from 'node:child_process'
import { checkCoverage, changedFiles, loadManifest } from './upstream-patches.ts'

const root = process.cwd()
const manifest = loadManifest(root)
const violations = checkCoverage(changedFiles(root, manifest), manifest)
if (violations.length > 0) {
  for (const violation of violations) {
    console.error(`${violation.reason}: ${violation.path} [${violation.patchIds.join(', ')}]`)
  }
  process.exitCode = 1
} else {
  const patchPaths = manifest.patches.map(patch => `upstream-patches/${patch.file}`)
  try {
    for (const path of patchPaths) execFileSync('git', ['apply', '--check', '--binary', path], { cwd: root })
    console.log('upstream patches cover every changed upstream path and apply to the baseline')
  } catch {
    for (const path of patchPaths) {
      execFileSync('git', ['apply', '--check', '--binary', '--reverse', path], { cwd: root })
    }
    console.log('upstream patches cover every changed upstream path and are already applied')
  }
}
