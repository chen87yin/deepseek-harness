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
 * Resolve one shop's complete login data for the packaged runner only.
 * @param shopId - stable configured shop identity.
 * @param options - optional database path.
 * @returns platform and login data plus the non-secret same-platform shop count for the runner.
 */
export function resolveLoginAccount(shopId, options = {}) {
  const document = readStoredDocument(options.dbPath)
  const shop = document.shops.find(item => item.id === shopId)
  if (shop === undefined) throw new Error('Configured shop was not found')
  return {
    id: shop.id,
    shopName: shop.shopName,
    platformId: shop.platformId,
    accountTypeId: shop.accountTypeId,
    loginAccount: shop.loginAccount,
    password: shop.password,
    samePlatformShopCount: document.shops.filter(item => item.platformId === shop.platformId).length,
  }
}

/**
 * Load and validate the complete stored document without exposing values.
 * @param dbPath - optional database path override.
 * @returns validated stored shop document.
 */
function readStoredDocument(dbPath = resolveDatabasePath()) {
  if (!existsSync(dbPath)) throw new Error('Multi-shop database was not found')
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
  const [command, shopId, explicitPath] = argv
  if (command === 'list') {
    process.stdout.write(`${JSON.stringify(listShops(shopId === undefined ? {} : { dbPath: shopId }))}\n`)
    return
  }
  if (command === 'resolve' && shopId !== undefined) {
    process.stdout.write(`${JSON.stringify(resolveLoginAccount(shopId, explicitPath === undefined ? {} : { dbPath: explicitPath }))}\n`)
    return
  }
  process.stderr.write('Usage: shop-store.mjs list [database-path] | resolve <shop-id> [database-path]\n')
  process.exitCode = 2
}

const invokedPath = process.argv[1]
if (invokedPath !== undefined && import.meta.url === pathToFileURL(resolve(invokedPath)).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : 'Shop store read failed'}\n`)
    process.exitCode = 1
  })
}
