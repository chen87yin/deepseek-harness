import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import { describe, expect, it } from 'vitest'
import * as PlatformLogin from '../src/index.ts'

const SKILL_ROOT = fileURLToPath(new URL('../assets/platform-login/', import.meta.url))
const STORE_SCRIPT = join(SKILL_ROOT, 'scripts', 'shop-store.mjs')
const LOGIN_SCRIPT = join(SKILL_ROOT, 'scripts', 'platform-login.ps1')

function writeShopDatabase(databasePath: string, shops: readonly Record<string, unknown>[]): void {
  const database = new DatabaseSync(databasePath)
  database.exec(`
    CREATE TABLE u_shop_management_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    ) STRICT
  `)
  database.prepare('INSERT INTO u_shop_management_state (key, value) VALUES (?, ?)').run('current', JSON.stringify({
    version: 1,
    shops,
    schedule: null,
  }))
  database.close()
}

function shopFixture(id: string, overrides: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    id,
    platformId: 'taobao-tmall',
    accountTypeId: 'merchant',
    shopName: `店铺 ${id}`,
    loginAccount: `account-${id}`,
    password: `password-${id}`,
    categories: ['trade-customer'],
    scheduledCollection: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('platform-login skill', () => {
  it('registers and disposes the bundled login workflow', async () => {
    const ctx = new Context()
    await ctx.plugin(SkillRegistry)
    const fiber = await ctx.plugin(PlatformLogin)

    expect(await ctx.skills.list()).toEqual([{
      name: 'platform-login',
      description: 'Use when a platform data tool reports BROWSER_TARGET_REQUIRED or LOGIN_REQUIRED, or when the user explicitly asks to open or sign in to a platform data backend.',
      invocation: { modelInvocable: true, userInvocable: true },
      provider: 'platform-login',
      source: 'bundled',
      resourceBase: { kind: 'directory', path: SKILL_ROOT },
    }])
    const loaded = await ctx.skills.get('platform-login')
    expect(loaded?.content).toContain('Do not open a browser')
    expect(loaded?.content).toContain('one tab for every requested backend')
    expect(loaded?.content).toContain('Stop all platform automation immediately')
    expect(loaded?.content).toContain('notify through connectors already configured and connected')
    expect(loaded?.content).toContain('A connector failure must not delay the pause')
    expect(loaded?.content).toContain('When `taobao-tmall` has no configured shop')
    expect(loaded?.content).toContain('opens the backend tabs and enters manual login')
    expect(loaded?.content).toContain('automatically uses the saved account and password when exactly one shop is configured')
    expect(loaded?.content).toContain('When `taobao-tmall` has more than one configured shop')
    expect(loaded?.content).toContain('ask with `ask_user_question` before opening Chrome')
    expect(loaded?.content).toContain('`status: "shop-selection-required"` (exit 4)')
    expect(loaded?.content).toContain('`status: "manual-login-required"` (exit 5)')
    expect(loaded?.content).not.toContain('name: platform-login')
    expect(loaded?.resourceBase).toEqual({ kind: 'directory', path: SKILL_ROOT })

    await fiber.dispose()
    expect(await ctx.skills.list()).toEqual([])
  })

  it('registers the packaged Chrome Platform installation skill from the Desktop resource root', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dsh-platform-install-skill-'))
    const skillRoot = join(directory, 'skills')
    const skillDirectory = join(skillRoot, 'dsh-chrome-platform-install')
    const previous = process.env.DSH_CHROME_PLATFORM_SKILL_ROOT
    await mkdir(skillDirectory, { recursive: true })
    await writeFile(join(skillDirectory, 'SKILL.md'), [
      '---',
      'name: dsh-chrome-platform-install',
      'description: Install the packaged Chrome Platform extension.',
      '---',
      '',
      '# Install',
      '',
      'Use the packaged resources.',
      '',
    ].join('\n'), 'utf8')
    process.env.DSH_CHROME_PLATFORM_SKILL_ROOT = skillRoot
    try {
      const ctx = new Context()
      await ctx.plugin(SkillRegistry)
      const fiber = await ctx.plugin(PlatformLogin)

      expect((await ctx.skills.list()).map(skill => skill.name)).toEqual([
        'dsh-chrome-platform-install',
        'platform-login',
      ])
      const loaded = await ctx.skills.get('dsh-chrome-platform-install')
      expect(loaded).toMatchObject({
        name: 'dsh-chrome-platform-install',
        description: 'Install the packaged Chrome Platform extension.',
        provider: 'chrome-platform-install',
        source: 'bundled',
        resourceBase: { kind: 'directory', path: skillDirectory },
        content: '# Install\n\nUse the packaged resources.',
      })

      await fiber.dispose()
      expect((await ctx.skills.list()).map(skill => skill.name)).toEqual([])
    } finally {
      if (previous === undefined) delete process.env.DSH_CHROME_PLATFORM_SKILL_ROOT
      else process.env.DSH_CHROME_PLATFORM_SKILL_ROOT = previous
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('lists shops without credentials and resolves credentials only for private callers', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dsh-platform-login-'))
    const databasePath = join(directory, 'shop-management.sqlite')
    const database = new DatabaseSync(databasePath)
    database.exec(`
      CREATE TABLE u_shop_management_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      ) STRICT
    `)
    database.prepare('INSERT INTO u_shop_management_state (key, value) VALUES (?, ?)').run('current', JSON.stringify({
      version: 1,
      shops: [
        {
          id: 'shop-one',
          platformId: 'taobao-tmall',
          accountTypeId: 'merchant',
          shopName: '测试店铺',
          loginAccount: 'fixture-account',
          password: 'fixture-password',
          categories: ['trade-customer'],
          scheduledCollection: true,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'shop-two',
          platformId: 'taobao-tmall',
          accountTypeId: 'merchant',
          shopName: '第二店铺',
          loginAccount: 'fixture-account-two',
          password: 'fixture-password-two',
          categories: ['trade-customer'],
          scheduledCollection: false,
          createdAt: '2026-01-02T00:00:00.000Z',
          updatedAt: '2026-01-02T00:00:00.000Z',
        },
      ],
      schedule: null,
    }))
    database.close()

    try {
      const listed = spawnSync(process.execPath, [STORE_SCRIPT, 'list', databasePath], { encoding: 'utf8' })
      expect(listed.status, listed.stderr).toBe(0)
      expect(JSON.parse(listed.stdout)).toEqual([
        {
          id: 'shop-one',
          shopName: '测试店铺',
          platformId: 'taobao-tmall',
          accountTypeId: 'merchant',
          categories: ['trade-customer'],
          scheduledCollection: true,
        },
        {
          id: 'shop-two',
          shopName: '第二店铺',
          platformId: 'taobao-tmall',
          accountTypeId: 'merchant',
          categories: ['trade-customer'],
          scheduledCollection: false,
        },
      ])
      expect(listed.stdout).not.toContain('fixture-account')
      expect(listed.stdout).not.toContain('fixture-password')

      const resolved = spawnSync(
        process.execPath,
        [STORE_SCRIPT, 'resolve', 'taobao-tmall', 'shop-one'],
        { encoding: 'utf8', env: { ...process.env, DSH_SHOP_MANAGEMENT_DB: databasePath } },
      )
      expect(resolved.status, resolved.stderr).toBe(0)
      expect(JSON.parse(resolved.stdout)).toMatchObject({
        kind: 'configured',
        id: 'shop-one',
        shopName: '测试店铺',
        platformId: 'taobao-tmall',
        loginAccount: 'fixture-account',
        password: 'fixture-password',
        samePlatformShopCount: 2,
      })
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('returns manual-login when the selected platform has no configured shop', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dsh-platform-login-manual-'))
    const databasePath = join(directory, 'missing.sqlite')
    try {
      const resolved = spawnSync(
        process.execPath,
        [STORE_SCRIPT, 'resolve', 'taobao-tmall'],
        { encoding: 'utf8', env: { ...process.env, DSH_SHOP_MANAGEMENT_DB: databasePath } },
      )
      expect(resolved.status, resolved.stderr).toBe(0)
      expect(JSON.parse(resolved.stdout)).toEqual({
        kind: 'manual-login',
        platformId: 'taobao-tmall',
        samePlatformShopCount: 0,
      })
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('lists an empty catalog and selects manual login for an initialized empty store', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dsh-platform-login-empty-'))
    const databasePath = join(directory, 'shop-management.sqlite')
    writeShopDatabase(databasePath, [])
    try {
      const listed = spawnSync(process.execPath, [STORE_SCRIPT, 'list', databasePath], { encoding: 'utf8' })
      expect(listed.status, listed.stderr).toBe(0)
      expect(JSON.parse(listed.stdout)).toEqual([])

      const resolved = spawnSync(
        process.execPath,
        [STORE_SCRIPT, 'resolve', 'taobao-tmall'],
        { encoding: 'utf8', env: { ...process.env, DSH_SHOP_MANAGEMENT_DB: databasePath } },
      )
      expect(resolved.status, resolved.stderr).toBe(0)
      expect(JSON.parse(resolved.stdout)).toEqual({
        kind: 'manual-login',
        platformId: 'taobao-tmall',
        samePlatformShopCount: 0,
      })
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('selects the only configured shop without requiring its id', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dsh-platform-login-single-'))
    const databasePath = join(directory, 'shop-management.sqlite')
    writeShopDatabase(databasePath, [shopFixture('shop-one')])
    try {
      const resolved = spawnSync(
        process.execPath,
        [STORE_SCRIPT, 'resolve', 'taobao-tmall'],
        { encoding: 'utf8', env: { ...process.env, DSH_SHOP_MANAGEMENT_DB: databasePath } },
      )
      expect(resolved.status, resolved.stderr).toBe(0)
      expect(JSON.parse(resolved.stdout)).toMatchObject({
        kind: 'configured',
        id: 'shop-one',
        loginAccount: 'account-shop-one',
        password: 'password-shop-one',
        samePlatformShopCount: 1,
      })
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('requires selection without returning credentials when several shops match', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dsh-platform-login-multiple-'))
    const databasePath = join(directory, 'shop-management.sqlite')
    writeShopDatabase(databasePath, [shopFixture('shop-one'), shopFixture('shop-two')])
    try {
      const resolved = spawnSync(
        process.execPath,
        [STORE_SCRIPT, 'resolve', 'taobao-tmall'],
        { encoding: 'utf8', env: { ...process.env, DSH_SHOP_MANAGEMENT_DB: databasePath } },
      )
      expect(resolved.status, resolved.stderr).toBe(0)
      expect(JSON.parse(resolved.stdout)).toEqual({
        kind: 'selection-required',
        platformId: 'taobao-tmall',
        samePlatformShopCount: 2,
      })
      expect(resolved.stdout).not.toContain('account-shop-')
      expect(resolved.stdout).not.toContain('password-shop-')
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('ships the Windows runner with the native helper beside it', async () => {
    const runner = await readFile(join(SKILL_ROOT, 'scripts', 'platform-login.ps1'), 'utf8')
    const helper = await readFile(join(SKILL_ROOT, 'scripts', 'PlatformLoginNative.cs'), 'utf8')
    expect(runner).toContain('Join-Path $PSScriptRoot \'shop-store.mjs\'')
    expect(runner).toContain('Select-BackendTab -Root $Root -Definition $Definition')
    expect(runner).toContain('function Get-HumanVerificationKind')
    expect(runner).toContain("Kind = 'slider'")
    expect(runner).toContain("Kind = 'sms'")
    expect(runner).toContain("Kind = 'device-confirmation'")
    expect(runner).toContain('[switch]$ShopSelectionConfirmed')
    expect(runner).toContain('samePlatformShopCount')
    expect(runner).toContain("Status 'shop-selection-required'")
    expect(runner).toContain("Status 'manual-login-required'")
    expect(runner).toContain('function Test-LoginPage')
    expect(runner).not.toMatch(/\[Parameter\(Mandatory = \$true\)\]\s+\[ValidatePattern[^\]]+\]\s+\[string\]\$ShopId/u)
    expect(helper).toContain('public static int TypeText')
    expect(helper).toContain('public static void SmoothMove(int targetX, int targetY)')
    expect(helper).toContain('public static int PostText(IntPtr window, string text, int minDelayMs, int maxDelayMs)')
    expect(runner).toContain('function Invoke-HumanClick')
    expect(runner).toContain('[PlatformLoginNative]::PostText($script:windowHandle, $loginAccount, 20, 50)')
    expect(runner).toContain('[PlatformLoginNative]::TypeText($passwordText, 20, 50)')
    expect(runner).toContain('Invoke-HumanClick -Center $buttonCenter -HoldMs 70')
    expect(runner).not.toContain('$accountPattern.SetValue([string]$script:credentialRecord.loginAccount)')
    expect(runner).not.toContain('$passwordPattern.SetValue($passwordText)')
    expect(runner).not.toContain('InvokePattern]::Pattern).Invoke()')
  })

  it.skipIf(process.platform !== 'win32')('requires explicit confirmation before using a same-platform shop selection', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dsh-platform-login-selection-'))
    const databasePath = join(directory, 'shop-management.sqlite')
    const database = new DatabaseSync(databasePath)
    database.exec(`
      CREATE TABLE u_shop_management_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      ) STRICT
    `)
    const shop = {
      platformId: 'taobao-tmall',
      accountTypeId: 'merchant',
      loginAccount: 'fixture-account',
      password: 'fixture-password',
      categories: ['trade-customer'],
      scheduledCollection: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }
    database.prepare('INSERT INTO u_shop_management_state (key, value) VALUES (?, ?)').run('current', JSON.stringify({
      version: 1,
      shops: [
        { ...shop, id: 'shop-one', shopName: '测试店铺一' },
        { ...shop, id: 'shop-two', shopName: '测试店铺二' },
      ],
      schedule: null,
    }))
    database.close()

    try {
      const result = spawnSync(
        'pwsh',
        ['-NoProfile', '-File', LOGIN_SCRIPT, '-ShopId', 'shop-one', '-Backends', 'sycm'],
        {
          encoding: 'utf8',
          env: { ...process.env, DSH_SHOP_MANAGEMENT_DB: databasePath },
        },
      )
      expect(result.status, result.stderr).toBe(4)
      expect(JSON.parse(result.stdout)).toMatchObject({
        status: 'shop-selection-required',
        shopId: 'shop-one',
      })
      expect(result.stdout).not.toContain('fixture-account')
      expect(result.stdout).not.toContain('fixture-password')
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
