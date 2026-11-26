import { execFileSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { changedFiles, loadManifest, matchesPath } from './upstream-patches.ts'

const root = process.cwd()
const manifest = loadManifest(root)
const files = changedFiles(root, manifest).filter(path => manifest.patches.some(patch =>
  patch.include.some(pattern => matchesPath(pattern, path))
  && !patch.exclude.some(pattern => matchesPath(pattern, path))))
const baselineFiles = new Set(execFileSync('git', ['ls-tree', '-r', '--name-only', manifest.baseline], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
}).split(/\r?\n/u).filter(file => file !== ''))
const tracked = files.filter(file => baselineFiles.has(file))

for (let index = 0; index < tracked.length; index += 80) {
  const batch = tracked.slice(index, index + 80)
  execFileSync('git', ['restore', '--source', manifest.baseline, '--staged', '--worktree', '--', ...batch], {
    cwd: root,
    stdio: 'inherit',
  })
}

for (const file of files.filter(file => !baselineFiles.has(file))) {
  const path = resolve(root, file)
  if (path.startsWith(`${root}${sep}`) && existsSync(path)) rmSync(path, { force: true })
}
console.log(`restored ${String(files.length)} patched upstream files to ${manifest.baseline}`)
