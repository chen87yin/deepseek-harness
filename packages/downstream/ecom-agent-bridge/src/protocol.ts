/** Strict local Named Pipe messages accepted by the ecom agent bridge. */

import { z } from 'zod'
import { isSkillName } from '@deepseek-ai/dsh-skill'
import { BRIDGE_ERROR_CODES } from './error.ts'

/** Public bridge method names in protocol order. */
export const BRIDGE_METHODS = [
  'bridge.syncChromeTemplate',
  'bridge.loginPlatform',
  'bridge.closeBrowser',
  'bridge.generateReport',
  'bridge.cancelOperation',
  'bridge.resetSession',
] as const

/** Method name accepted by the local protocol. */
export type BridgeMethod = typeof BRIDGE_METHODS[number]

const nonEmpty = z.string().min(1)
const timestamp = z.iso.datetime({ offset: true })

/** Caller authentication message sent once before request lines. */
export const BridgeHelloSchema = z.object({
  type: z.literal('bridge.hello'),
  protocolVersion: z.literal(1),
  role: z.literal('caller'),
  authToken: nonEmpty,
}).strict()

/** Caller authentication message. */
export type BridgeHello = z.infer<typeof BridgeHelloSchema>

/** Chrome template synchronization parameters. */
export const BridgeSyncChromeTemplateParamsSchema = z.object({
  state: z.enum(['ready', 'not_initialized', 'stale', 'error']),
  templateDirectory: nonEmpty,
  extensionId: nonEmpty,
  extensionVersion: nonEmpty,
  chromeVersion: nonEmpty,
  initializedAt: timestamp,
  reason: z.string().nullable(),
}).strict()

/** One platform account used by a login operation. */
export const BridgeLoginProfileSchema = z.object({
  platform: nonEmpty,
  loginUrl: z.url(),
  loginAccount: nonEmpty,
  loginPassword: nonEmpty,
}).strict()

/** One validated platform login profile supplied by the local caller. */
export type BridgeLoginProfile = z.infer<typeof BridgeLoginProfileSchema>

/** Platform login parameters. */
export const BridgeLoginPlatformParamsSchema = z.object({
  bridgeSessionId: nonEmpty,
  loginProfiles: z.array(BridgeLoginProfileSchema).min(1),
}).strict()

/** Browser close parameters. */
export const BridgeCloseBrowserParamsSchema = z.object({
  bridgeSessionId: nonEmpty,
  reason: z.enum(['completed', 'failed', 'cancelled']),
}).strict()

/** Report generation parameters. */
export const BridgeGenerateReportParamsSchema = z.object({
  bridgeSessionId: nonEmpty,
  workspaceDirectory: nonEmpty,
  skillName: z.string().refine(isSkillName, 'Expected a kebab-case skill name'),
  shopName: z.string().refine(value => value.trim().length > 0, 'Expected a nonblank shop name'),
}).strict()

/** Operation cancellation parameters. */
export const BridgeCancelOperationParamsSchema = z.object({
  bridgeSessionId: nonEmpty,
  target: z.enum(['login', 'report']),
  reason: nonEmpty,
}).strict()

/** Session reset parameters. */
export const BridgeResetSessionParamsSchema = z.object({}).strict()

const requestBase = {
  type: z.literal('request'),
  requestId: z.uuid(),
}

/** Validated request envelope for all six public methods. */
export const BridgeRequestSchema = z.discriminatedUnion('method', [
  z.object({
    ...requestBase,
    method: z.literal('bridge.syncChromeTemplate'),
    params: BridgeSyncChromeTemplateParamsSchema,
  }).strict(),
  z.object({
    ...requestBase,
    method: z.literal('bridge.loginPlatform'),
    params: BridgeLoginPlatformParamsSchema,
  }).strict(),
  z.object({
    ...requestBase,
    method: z.literal('bridge.closeBrowser'),
    params: BridgeCloseBrowserParamsSchema,
  }).strict(),
  z.object({
    ...requestBase,
    method: z.literal('bridge.generateReport'),
    params: BridgeGenerateReportParamsSchema,
  }).strict(),
  z.object({
    ...requestBase,
    method: z.literal('bridge.cancelOperation'),
    params: BridgeCancelOperationParamsSchema,
  }).strict(),
  z.object({
    ...requestBase,
    method: z.literal('bridge.resetSession'),
    params: BridgeResetSessionParamsSchema,
  }).strict(),
])

/** Validated request accepted by the bridge. */
export type BridgeRequest = z.infer<typeof BridgeRequestSchema>

/** Parameters for each public method. */
export type BridgeMethodParams = {
  'bridge.syncChromeTemplate': z.infer<typeof BridgeSyncChromeTemplateParamsSchema>
  'bridge.loginPlatform': z.infer<typeof BridgeLoginPlatformParamsSchema>
  'bridge.closeBrowser': z.infer<typeof BridgeCloseBrowserParamsSchema>
  'bridge.generateReport': z.infer<typeof BridgeGenerateReportParamsSchema>
  'bridge.cancelOperation': z.infer<typeof BridgeCancelOperationParamsSchema>
  'bridge.resetSession': z.infer<typeof BridgeResetSessionParamsSchema>
}

/** Successful template synchronization result. */
export interface BridgeSyncChromeTemplateResult {
  accepted: true
  state: 'ready' | 'not_initialized' | 'stale' | 'error'
}

/** Successful platform login result. */
export interface BridgeLoginPlatformResult {
  loginSucceeded: true
  browserKeptOpen: true
}

/** Successful browser close result. */
export interface BridgeCloseBrowserResult {
  closed: true
  profileRemoved: true
}

/** One validated report artifact. */
export interface BridgeReportArtifact {
  type: 'HTML' | 'MARKDOWN' | 'JSON'
  path: string
  contentType: string
  sizeBytes: number
  sha256: string
}

/** Successful report generation result. */
export interface BridgeGenerateReportResult {
  artifacts: BridgeReportArtifact[]
}

/** Accepted cancellation result. */
export interface BridgeCancelOperationResult {
  cancelled: boolean
}

/** Completed bridge session reset result. */
export interface BridgeResetSessionResult {
  reset: boolean
}

/** Result produced by each public method. */
export type BridgeMethodResult = {
  'bridge.syncChromeTemplate': BridgeSyncChromeTemplateResult
  'bridge.loginPlatform': BridgeLoginPlatformResult
  'bridge.closeBrowser': BridgeCloseBrowserResult
  'bridge.generateReport': BridgeGenerateReportResult
  'bridge.cancelOperation': BridgeCancelOperationResult
  'bridge.resetSession': BridgeResetSessionResult
}

/** Serialized public error payload. */
export const BridgeErrorPayloadSchema = z.object({
  code: z.enum(BRIDGE_ERROR_CODES),
  message: nonEmpty,
}).strict()
