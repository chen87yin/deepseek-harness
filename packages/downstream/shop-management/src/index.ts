import ShopManagementService from './service.ts'

export {
  defaultChromeDiscoveryInternals,
  detectGoogleChrome,
  type ChromeDetectionResult,
  type ChromeDiscoveryInternals,
  type ChromeVersionResult,
} from './chrome.ts'
export {
  ACCOUNT_TYPE_IDS,
  ACCOUNT_TYPE_MERCHANT,
  CATEGORY_ADVERTISING_MARKETING,
  CATEGORY_AFTER_SALES_SERVICE,
  CATEGORY_PRODUCT_SALES,
  CATEGORY_TRADE_CUSTOMER,
  CATEGORY_TRAFFIC_CONVERSION,
  COLLECTION_CATEGORY_IDS,
  PLATFORM_DOUYIN,
  PLATFORM_JD,
  PLATFORM_PINDUODUO,
  PLATFORM_TAOBAO_TMALL,
  SHOP_PLATFORM_IDS,
} from './catalog.ts'
export { createShopStore, type ShopStore } from './store.ts'
export {
  ShopManagementError,
  ShopManagementService,
  type ShopManagementConfig,
} from './service.ts'
export type {
  AccountTypeId,
  CollectionCategoryId,
  CollectionScheduleRecord,
  ResolvedLoginAccount,
  ShopDocument,
  ShopId,
  ShopManagementState,
  ShopPlatformId,
  ShopRecord,
  ShopSaveRequest,
  SaveCollectionScheduleRequest,
  ShopLoginStatus,
} from './types.ts'

export default ShopManagementService
