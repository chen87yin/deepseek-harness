#!/usr/bin/env node
/** Read-only access to the multi-shop SQLite state for the login runner. */

import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'

const STORE_TABLE = 'u_shop_management_state'
const STORE_KEY = 'current'

/**
 * Resolve the multi-shop database path without reading any stored value.
 * @param env - process environment used by the Harness host.
 * @returns absolute SQLite path.
 */
export function resolveDatabasePath(env = process.env) {
  const explicit = env.DSH_SHOP_MANAGEMENT_DB?.trim()
  if (explicit !== undefined && explicit.length > 0) return resolve(explicit)
  const home = env.DSH_HOME?.trim()
  const dshHome = home !== undefined && home.length > 0 ? home : join(homedir(), '.dsh')
  return join(dshHome, 'storages', 'shop-management.sqlite')
}

/**
 * List configured shops without login accounts or passwords.
 * @param options - optional database path.
 * @returns non-secret shop summaries.
 */
export function listShops(options = {}) {
  return readStoredDocument(options.dbPath).shops.map(shop => ({
    id: shop.id,
    shopName: shop.shopName,
    platformId: shop.platformId,
    accountTypeId: shop.accountTypeId,
    categories: shop.categories,
    scheduledCollection: shop.scheduledCollection,
  }))
}

/**
 * Select the configured login for a platform or report that manual login is required.
 * @param platformId - platform whose backends the runner will open.
 * @param shopId - optional configured shop identity explicitly chosen for this login.
 * @param options - optional database path.
 * @returns configured credentials, a manual-login result, or a credential-free selection requirement.
 */
export function resolvePlatformLogin(platformId, shopId, options = {}) {
  const document = readStoredDocument(options.dbPath)
  const matching = document.shops.filter(item => item.platformId === platformId)
  if (shopId === undefined) {
    if (matching.length === 0) {
      return {
        kind: 'manual-login',
        platformId,
        samePlatformShopCount: 0,
      }
    }
    if (matching.length > 1) {
      return {
        kind: 'selection-required',
        platformId,
        samePlatformShopCount: matching.length,
      }
    }
    return configuredLogin(matching[0], 1)
  }
  const shop = document.shops.find(item => item.id === shopId)
  if (shop === undefined) throw new Error('Configured shop was not found')
  if (shop.platformId !== platformId) {
    throw new Error('Configured shop belongs to a different platform')
  }
  return configuredLogin(shop, matching.length)
}

function configuredLogin(shop, samePlatformShopCount) {
  return {
    kind: 'configured',
    id: shop.id,
    shopName: shop.shopName,
    platformId: shop.platformId,
    accountTypeId: shop.accountTypeId,
    loginAccount: shop.loginAccount,
    password: shop.password,
    samePlatformShopCount,
  }
}

/**
 * Load and validate the complete stored document without exposing values.
 * @param dbPath - optional database path override.
 * @returns validated stored shop document.
 */
function readStoredDocument(dbPath = resolveDatabasePath()) {
  if (!existsSync(dbPath)) return { version: 1, shops: [], schedule: null }
  const database = new DatabaseSync(dbPath, { readOnly: true })
  try {
    const row = database.prepare(`SELECT value FROM "${STORE_TABLE}" WHERE key = ?`).get(STORE_KEY)
    if (row === undefined || typeof row.value !== 'string') {
      return { version: 1, shops: [], schedule: null }
    }
    const parsed = JSON.parse(row.value)
    if (!isRecord(parsed) || parsed.version !== 1 || !Array.isArray(parsed.shops)) {
      throw new Error('Multi-shop data has an unsupported format')
    }
    for (const shop of parsed.shops) validateShop(shop)
    return parsed
  } finally {
    database.close()
  }
}

/** Validate the fields consumed by the login runner without creating a second schema owner. */
function validateShop(value) {
  if (!isRecord(value)
    || typeof value.id !== 'string' || value.id.length === 0
    || typeof value.shopName !== 'string' || value.shopName.length === 0
    || typeof value.platformId !== 'string' || value.platformId.length === 0
    || typeof value.accountTypeId !== 'string' || value.accountTypeId.length === 0
    || typeof value.loginAccount !== 'string' || value.loginAccount.length === 0
    || typeof value.password !== 'string' || value.password.length === 0
    || !Array.isArray(value.categories)
    || typeof value.scheduledCollection !== 'boolean') {
    throw new Error('Multi-shop data is invalid')
  }
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function main(argv) {
  const [command, first, second] = argv
  if (command === 'list') {
    process.stdout.write(`${JSON.stringify(listShops(first === undefined ? {} : { dbPath: first }))}\n`)
    return
  }
  if (command === 'resolve' && first !== undefined) {
    const shopId = second === undefined || second.trim() === '' ? undefined : second.trim()
    process.stdout.write(`${JSON.stringify(resolvePlatformLogin(first, shopId))}\n`)
    return
  }
  process.stderr.write('Usage: shop-store.mjs list [database-path] | resolve <platform-id> [shop-id]\n')
  process.exitCode = 2
}

const invokedPath = process.argv[1]
if (invokedPath !== undefined && import.meta.url === pathToFileURL(resolve(invokedPath)).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : 'Shop store read failed'}\n`)
    process.exitCode = 1
  })
}
