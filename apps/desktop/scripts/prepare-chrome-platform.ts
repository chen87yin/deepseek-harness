/** Stage the versioned Chrome Platform extension install kit into the Windows Desktop target resources. */

import { execFile } from 'node:child_process'
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { parseArgs, promisify } from 'node:util'
import {
  CHROME_PLATFORM_EXTENSION_FILES,
  CHROME_PLATFORM_RUNTIME_PACKAGE_NAMES,
  readChromePlatformInstallKit,
  verifyChromePlatformInstallKit,
  verifyChromePlatformRuntimePackages,
} from '../src/chrome-platform-install-kit.ts'
import { resolveDesktopTargetBuildPaths } from './desktop-build-paths.mjs'
import { pnpmInvocation } from '../../../scripts/pnpm-invocation.ts'

const SOURCE_ENV = 'DSH_CHROME_PLATFORM_SOURCE_DIR'
const RESOURCE_GUIDE = [
  '## Harness 随包资源路径',
  '',
  '执行时以本 Skill 的 `resourceBase` 为起点，只使用以下随包文件：',
  '',
  '- 安装清单：`../../extension-install.json`',
  '- 未打包扩展：`../../extension/`',
  '- Native Host：`../../native-host.exe`',
  '- Native Host 注册脚本：`../../register-native-host.ps1`',
  '- Native Host 卸载脚本：`../../unregister-native-host.ps1`',
  '',
  '将上述相对路径解析为绝对路径；下文的 `$installManifest`、`$nativeHost` 和 `$registerNativeHost` 分别指这里的安装清单、Native Host 和注册脚本。不要搜索其他安装目录。',
].join('\n')

/** Insert the installation resource locations into the copied skill without changing its source frontmatter. */
function addResourceGuide(skill: string): string {
  const packaged = skill.replaceAll(
    '`deployment/installer/windows/register-native-host.ps1`',
    '`register-native-host.ps1`',
  )
  const heading = /^# .+$/mu.exec(packaged)
  if (heading === null) throw new Error('chrome platform install skill has no level-one heading')
  const lineEnd = packaged.indexOf('\n', heading.index)
  if (lineEnd < 0) return `${packaged}\n\n${RESOURCE_GUIDE}\n`
  return `${packaged.slice(0, lineEnd + 1)}\n${RESOURCE_GUIDE}\n${packaged.slice(lineEnd + 1)}`
}

async function copyFileFromSource(source: string, destination: string): Promise<void> {
  await mkdir(dirname(destination), { recursive: true })
  await copyFile(source, destination)
}

/**
 * Stage one validated `dsh-chrome-platform` checkout into the Desktop target.
 * @param sourceRoot - `dsh-chrome-platform` checkout containing built extension and Native Host artifacts.
 * @param outputRoot - Destination desktop resource directory.
 * @returns validated install manifest and staged directory.
 */
export async function prepareChromePlatformInstallKit(
  sourceRoot: string,
  outputRoot: string,
): Promise<Awaited<ReturnType<typeof readChromePlatformInstallKit>> & { directory: string }> {
  const source = resolve(sourceRoot)
  const output = resolve(outputRoot)
  const installKit = join(source, 'apps', 'chrome-extension', 'install-kit')
  const metadata = await readChromePlatformInstallKit(installKit)

  await rm(output, { recursive: true, force: true })
  await mkdir(join(output, 'extension'), { recursive: true })
  await copyFileFromSource(join(installKit, 'extension-install.json'), join(output, 'extension-install.json'))
  for (const file of CHROME_PLATFORM_EXTENSION_FILES) {
    await copyFileFromSource(join(installKit, 'extension', file), join(output, 'extension', file))
  }
  const nativeHost = join(source, 'apps', 'native-host', 'dist', 'native-host.exe')
  await copyFileFromSource(nativeHost, join(output, 'native-host.exe'))
  for (const script of ['register-native-host.ps1', 'unregister-native-host.ps1']) {
    await copyFileFromSource(
      join(source, 'deployment', 'installer', 'windows', script),
      join(output, script),
    )
  }
  const sourceSkill = await readFile(
    join(source, 'skills', 'dsh-chrome-platform-install', 'SKILL.md'),
    'utf8',
  )
  const stagedSkill = join(output, 'skills', 'dsh-chrome-platform-install', 'SKILL.md')
  await mkdir(dirname(stagedSkill), { recursive: true })
  await writeFile(
    stagedSkill,
    addResourceGuide(sourceSkill),
    'utf8',
  )
  await verifyChromePlatformInstallKit(output)
  return { ...metadata, directory: output }
}

function pnpmFailure(action: string, error: unknown): Error {
  if (!(error instanceof Error)) return new Error(`desktop chrome platform: pnpm ${action} failed`)
  const output = 'stdout' in error && typeof error.stdout === 'string' ? error.stdout.trim() : ''
  const diagnostics = 'stderr' in error && typeof error.stderr === 'string' ? error.stderr.trim() : ''
  const detail = [output, diagnostics].filter(value => value.length > 0).join('\n')
  return new Error(`desktop chrome platform: pnpm ${action} failed${detail.length === 0 ? '' : `:\n${detail}`}`, { cause: error })
}

async function runPnpm(sourceRoot: string, args: readonly string[], action: string): Promise<void> {
  const invocation = pnpmInvocation(args)
  try {
    await promisify(execFile)(invocation.command, invocation.args, {
      cwd: sourceRoot,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
    })
  } catch (error) {
    throw pnpmFailure(action, error)
  }
}

async function buildRuntimeInputs(sourceRoot: string): Promise<void> {
  await runPnpm(sourceRoot, ['run', 'build:packages'], 'build:packages')
  await runPnpm(sourceRoot, ['run', 'build:native-host'], 'build:native-host')
}

async function packRuntimePackages(sourceRoot: string, outputRoot: string) {
  const source = resolve(sourceRoot)
  const output = resolve(outputRoot)
  await rm(output, { recursive: true, force: true })
  await mkdir(output, { recursive: true })
  await runPnpm(source, [
    'pack',
    '--recursive',
    '--workspace-concurrency=2',
    ...CHROME_PLATFORM_RUNTIME_PACKAGE_NAMES.map(name => `--filter=${name}`),
    '--pack-destination',
    output,
  ], 'pack')
  return await verifyChromePlatformRuntimePackages(output)
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      source: { type: 'string' },
      out: { type: 'string' },
      'packages-out': { type: 'string' },
    },
    allowPositionals: false,
  })
  const source = values.source ?? process.env[SOURCE_ENV]
  if (source === undefined || source.trim() === '') {
    throw new Error(`desktop chrome platform: set ${SOURCE_ENV} or pass --source`)
  }
  const sourceRoot = resolve(source)
  const output = values.out ?? resolveDesktopTargetBuildPaths().chromePlatform
  const packagesOutput = values['packages-out'] ?? resolveDesktopTargetBuildPaths().chromePlatformPackages
  await buildRuntimeInputs(sourceRoot)
  const metadata = await prepareChromePlatformInstallKit(sourceRoot, output)
  const packages = await packRuntimePackages(sourceRoot, packagesOutput)
  process.stdout.write(`${JSON.stringify({
    ...metadata,
    packagesDirectory: resolve(packagesOutput),
    packages: packages.map(entry => ({ name: entry.name, version: entry.version })),
  })}\n`)
}

if (import.meta.main) await main()
