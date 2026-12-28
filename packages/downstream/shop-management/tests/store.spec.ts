import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import {
  ACCOUNT_TYPE_MERCHANT,
  CATEGORY_PRODUCT_SALES,
  PLATFORM_TAOBAO_TMALL,
} from '../src/catalog.ts'
import { shopStateSchema } from '../src/store.ts'
import type { ShopId } from '../src/types.ts'

describe('shop storage schema', () => {
  it('accepts complete state with a password and rejects missing or invalid fields', () => {
    const now = '2026-12-27T10:00:00.000Z'
    const state = {
      version: 1,
      shops: [{
        id: brandString<ShopId>('shop-1'),
        platformId: PLATFORM_TAOBAO_TMALL,
        accountTypeId: ACCOUNT_TYPE_MERCHANT,
        shopName: '测试店铺',
        loginAccount: 'account',
        password: 'saved-password',
        categories: [CATEGORY_PRODUCT_SALES],
        scheduledCollection: true,
        createdAt: now,
        updatedAt: now,
      }],
      schedule: null,
    }
    expect(shopStateSchema.parse(state)).toMatchObject(state)
    expect(() => shopStateSchema.parse({ ...state, shops: [{ ...state.shops[0], password: '' }] })).toThrow()
  })

  it('rejects the obsolete deletion tombstone field', () => {
    const now = '2026-12-27T10:00:00.000Z'
    const state = {
      version: 1,
      shops: [{
        id: 'shop-1',
        platformId: PLATFORM_TAOBAO_TMALL,
        accountTypeId: ACCOUNT_TYPE_MERCHANT,
        shopName: '测试店铺',
        loginAccount: 'account',
        password: 'saved-password',
        categories: [CATEGORY_PRODUCT_SALES],
        scheduledCollection: true,
        createdAt: now,
        updatedAt: now,
        deleting: true,
      }],
      schedule: null,
    }
    expect(() => shopStateSchema.parse(state)).toThrow()
  })
})
