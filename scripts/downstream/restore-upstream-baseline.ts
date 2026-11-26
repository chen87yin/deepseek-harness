import { execFileSync } from 'node:child_process'
import { changedFiles, loadManifest, matchesPath } from './upstream-patches.ts'

const root = process.cwd()
const manifest = loadManifest(root)
const files = changedFiles(root, manifest).filter(path => manifest.patches.some(patch =>
  patch.include.some(pattern => matchesPath(pattern, path))
  && !patch.exclude.some(pattern => matchesPath(pattern, path))))

for (let index = 0; index < files.length; index += 80) {
  const batch = files.slice(index, index + 80)
  execFileSync('git', ['restore', '--source', manifest.baseline, '--staged', '--worktree', '--', ...batch], {
    cwd: root,
    stdio: 'inherit',
  })
}
console.log(`restored ${String(files.length)} patched upstream files to ${manifest.baseline}`)
