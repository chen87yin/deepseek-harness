/** Stage the versioned Chrome Platform extension install kit into the Windows Desktop target resources. */

import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import {
  CHROME_PLATFORM_EXTENSION_FILES,
  readChromePlatformInstallKit,
  verifyChromePlatformInstallKit,
} from '../src/chrome-platform-install-kit.ts'
import { resolveDesktopTargetBuildPaths } from './desktop-build-paths.mjs'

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

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      source: { type: 'string' },
      out: { type: 'string' },
    },
    allowPositionals: false,
  })
  const source = values.source ?? process.env[SOURCE_ENV]
  if (source === undefined || source.trim() === '') {
    throw new Error(`desktop chrome platform: set ${SOURCE_ENV} or pass --source`)
  }
  const output = values.out ?? resolveDesktopTargetBuildPaths().chromePlatform
  const metadata = await prepareChromePlatformInstallKit(source, output)
  process.stdout.write(`${JSON.stringify(metadata)}\n`)
}

if (import.meta.main) await main()
