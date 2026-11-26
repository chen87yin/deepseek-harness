import { applyPatches, loadManifest } from './upstream-patches.ts'

const root = process.cwd()
applyPatches(root, loadManifest(root))
console.log('upstream patches applied')
