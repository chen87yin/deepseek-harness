import { execFileSync } from 'node:child_process'
import {
  checkCoverage,
  checkPatchFreshness,
  changedFiles,
  loadManifest,
  upstreamChangedFiles,
} from './upstream-patches.ts'

const root = process.cwd()
const manifest = loadManifest(root)
const changed = changedFiles(root, manifest)
const upstreamChanged = upstreamChangedFiles(changed, manifest)
const patchPaths = manifest.patches.map(patch => `upstream-patches/${patch.file}`)

if (upstreamChanged.length === 0) {
  for (const path of patchPaths) {
    execFileSync('git', ['apply', '--check', '--binary', path], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  }
  console.log('upstream patches apply to the recorded baseline')
} else {
  const coverageViolations = checkCoverage(upstreamChanged, manifest)
  if (coverageViolations.length > 0) {
    for (const violation of coverageViolations) {
      console.error(`${violation.reason}: ${violation.path} [${violation.patchIds.join(', ')}]`)
    }
    process.exitCode = 1
  } else {
    const freshnessViolations = checkPatchFreshness(root, manifest, changed)
    if (freshnessViolations.length > 0) {
      for (const violation of freshnessViolations) {
        console.error(`${violation.reason}: upstream-patches/${violation.file}`)
      }
      process.exitCode = 1
    } else {
      for (const path of patchPaths) {
        execFileSync('git', ['apply', '--check', '--binary', '--reverse', path], {
          cwd: root,
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      }
      console.log('upstream patches cover every changed upstream path, match the current diff, and are already applied')
    }
  }
}
