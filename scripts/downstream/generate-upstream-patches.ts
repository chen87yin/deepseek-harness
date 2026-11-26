import { generatePatches, loadManifest } from './upstream-patches.ts'

const root = process.cwd()
for (const file of generatePatches(root, loadManifest(root))) console.log(`generated upstream-patches/${file}`)
