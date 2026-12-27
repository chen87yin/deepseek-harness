import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { COLLECTION_CATEGORY_IDS, PLATFORM_TAOBAO_TMALL, ACCOUNT_TYPE_MERCHANT } from '../src/catalog.ts'
import { createShopStore } from '../src/store.ts'
import type { ShopDocument, ShopId } from '../src/types.ts'

let root = ''

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-shop-store-'))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const shopId = (): ShopId => brandString<ShopId>('shop-test')

function sampleDocument(): ShopDocument {
  const now = '2026-12-27T10:00:00.000Z'
  return {
    version: 1,
    shops: [{
      id: shopId(),
      platformId: PLATFORM_TAOBAO_TMALL,
      accountTypeId: ACCOUNT_TYPE_MERCHANT,
      shopName: 'Test shop',
      loginAccount: 'shop-account',
      categories: COLLECTION_CATEGORY_IDS,
      scheduledCollection: true,
      createdAt: now,
      updatedAt: now,
    }],
    schedule: null,
  }
}

describe('shop configuration store', () => {
  it('round-trips non-secret shop records and rejects an unknown document version', async () => {
    const store = createShopStore(join(root, 'shops.json'))
    await store.save(sampleDocument())
    expect(await store.load()).toEqual(sampleDocument())
    await writeFile(join(root, 'shops.json'), '{"version":99,"shops":[],"schedule":null}')
    await expect(store.load()).rejects.toThrow('shop-management: unsupported document version')
  })
})
