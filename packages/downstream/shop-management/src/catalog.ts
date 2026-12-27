import { brandString } from '@deepseek-ai/dsh-brand'
import type { AccountTypeId, CollectionCategoryId, ShopPlatformId } from './types.ts'

/** Taobao/Tmall commerce platform identity. */
export const PLATFORM_TAOBAO_TMALL = brandString<ShopPlatformId>('taobao-tmall')

/** Douyin commerce platform identity. */
export const PLATFORM_DOUYIN = brandString<ShopPlatformId>('douyin')

/** JD commerce platform identity. */
export const PLATFORM_JD = brandString<ShopPlatformId>('jd')

/** Pinduoduo commerce platform identity. */
export const PLATFORM_PINDUODUO = brandString<ShopPlatformId>('pinduoduo')

/** All supported platform identities in stable display order. */
export const SHOP_PLATFORM_IDS: readonly ShopPlatformId[] = [
  PLATFORM_TAOBAO_TMALL,
  PLATFORM_DOUYIN,
  PLATFORM_JD,
  PLATFORM_PINDUODUO,
]

/** Merchant account type identity. */
export const ACCOUNT_TYPE_MERCHANT = brandString<AccountTypeId>('merchant')

/** All supported account type identities. */
export const ACCOUNT_TYPE_IDS: readonly AccountTypeId[] = [ACCOUNT_TYPE_MERCHANT]

/** Transaction and customer collection category identity. */
export const CATEGORY_TRADE_CUSTOMER = brandString<CollectionCategoryId>('trade-customer')

/** Traffic and conversion collection category identity. */
export const CATEGORY_TRAFFIC_CONVERSION = brandString<CollectionCategoryId>('traffic-conversion')

/** Advertising and marketing collection category identity. */
export const CATEGORY_ADVERTISING_MARKETING = brandString<CollectionCategoryId>('advertising-marketing')

/** Product and sales collection category identity. */
export const CATEGORY_PRODUCT_SALES = brandString<CollectionCategoryId>('product-sales')

/** After-sales and service collection category identity. */
export const CATEGORY_AFTER_SALES_SERVICE = brandString<CollectionCategoryId>('after-sales-service')

/** All supported collection category identities in stable display order. */
export const COLLECTION_CATEGORY_IDS: readonly CollectionCategoryId[] = [
  CATEGORY_TRADE_CUSTOMER,
  CATEGORY_TRAFFIC_CONVERSION,
  CATEGORY_ADVERTISING_MARKETING,
  CATEGORY_PRODUCT_SALES,
  CATEGORY_AFTER_SALES_SERVICE,
]
