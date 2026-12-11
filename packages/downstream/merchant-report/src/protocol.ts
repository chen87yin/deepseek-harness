/** External merchant report wire schemas and response mapping. */

import { z } from 'zod'
import type {
  MerchantReport,
  MerchantReportArtifact,
  MerchantReportJob,
  MerchantReportJobAccepted,
  MerchantReportJobDetail,
  MerchantReportJobPage,
  MerchantReportJsonObject,
  MerchantReportJsonValue,
  MerchantReportResult,
  MerchantShop,
} from './types.ts'

const successCode = '00000'
const protocolFailure: Extract<MerchantReportResult<never>, { readonly ok: false }> = {
  ok: false,
  code: 'merchant-report/protocol',
  message: '报表服务返回了无法识别的数据',
}

const optionalText = z.string().nullable().optional().transform(value => value ?? undefined)

/** JSON value schema shared by report parameter descriptions and frozen values. */
export const jsonValueSchema: z.ZodType<MerchantReportJsonValue> = z.lazy(() => z.union([
  z.null(),
  z.boolean(),
  z.number(),
  z.string(),
  z.array(jsonValueSchema),
  z.record(z.string(), jsonValueSchema),
]))

/** JSON object schema shared by report parameter descriptions and frozen values. */
export const jsonObjectSchema = z.record(z.string(), jsonValueSchema)

const reportWire = z.object({
  id: z.string().min(1),
  report_name: z.string(),
  description: optionalText,
  parameter_schema: jsonObjectSchema,
  sort_order: z.number().int(),
  selected: z.boolean(),
})

const shopWire = z.object({
  shop_id: z.string().min(1),
  shop_name: z.string(),
  status: z.string(),
  platform_accounts: z.array(z.object({ platform: z.string() })).default([]),
})

const jobStatus = z.enum(['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELED'])

const jobWire = z.object({
  id: z.string().min(1),
  report_id: z.string().min(1),
  report_name: optionalText,
  status: jobStatus,
  error_code: optionalText,
  error_message: optionalText,
  created_at: z.string(),
  finished_at: optionalText,
})

const artifactWire = z.object({
  type: z.enum(['HTML', 'MARKDOWN', 'JSON']),
  file_name: z.string(),
  content_type: z.string(),
  size_bytes: z.number().int().nonnegative(),
  download_url: z.url(),
})

const acceptedWire = z.object({
  task_id: z.string().min(1),
  status: z.literal('QUEUED'),
  created_at: z.string(),
})

/** Parsed report catalog. */
export const reportListSchema = z.array(reportWire)
  .transform((reports): MerchantReport[] => reports.map(report => ({
    id: report.id,
    name: report.report_name,
    ...(report.description === undefined ? {} : { description: report.description }),
    parameterSchema: report.parameter_schema,
    sortOrder: report.sort_order,
    selected: report.selected,
  })))
  .transform(reports => reports.toSorted((left, right) => left.sortOrder - right.sortOrder))

/** Parsed shop catalog. */
export const shopListSchema = z.object({
  records: z.array(shopWire),
}).transform(({ records }): MerchantShop[] => records.map(shop => ({
  id: shop.shop_id,
  name: shop.shop_name,
  status: shop.status,
  platforms: [...new Set(shop.platform_accounts.map(account => account.platform))],
})))

/** Parsed report job page. */
export const jobListSchema = z.object({
  records: z.array(jobWire),
  total: z.number().int().nonnegative(),
  page_number: z.number().int().positive(),
  page_size: z.number().int().positive(),
}).transform((page): MerchantReportJobPage => ({
  records: page.records.map(toJob),
  total: page.total,
  pageNumber: page.page_number,
  pageSize: page.page_size,
}))

/** Parsed report job detail. */
export const jobDetailSchema = jobWire.extend({
  parameter_values: jsonObjectSchema,
  shop_ids: z.array(z.string()),
  started_at: optionalText,
  artifacts: z.array(artifactWire),
}).transform((job): MerchantReportJobDetail => ({
  ...toJob(job),
  parameterValues: job.parameter_values,
  shopIds: job.shop_ids,
  ...(job.started_at === undefined ? {} : { startedAt: job.started_at }),
  artifacts: job.artifacts.map(toArtifact),
}))

/** Parsed immediate report job acceptance. */
export const acceptedJobSchema = acceptedWire.transform((job): MerchantReportJobAccepted => ({
  taskId: job.task_id,
  status: job.status,
  createdAt: job.created_at,
}))

const envelopeSchema = z.object({
  code: z.string(),
  message: z.string(),
  data: z.unknown(),
})

/**
 * Parse one HTTP response body against the selected report data schema.
 * @param status - HTTP response status.
 * @param payload - decoded JSON body, or undefined when decoding failed.
 * @param schema - Zod parser for the successful `data` member.
 * @returns the mapped value or a stable local/backend failure.
 */
export function parseMerchantReportResponse<T>(
  status: number,
  payload: unknown,
  schema: z.ZodType<T>,
): MerchantReportResult<T> {
  const envelope = envelopeSchema.safeParse(payload)
  if (!envelope.success) return { ...protocolFailure, status }
  if (envelope.data.code !== successCode) {
    return {
      ok: false,
      code: envelope.data.code,
      message: envelope.data.message,
      status,
    }
  }
  if (status < 200 || status >= 300) return { ...protocolFailure, status }
  const data = schema.safeParse(envelope.data.data)
  if (!data.success) return { ...protocolFailure, status }
  return { ok: true, value: data.data }
}

/** Parse a successful response whose business data is null. */
export const voidSchema = z.null()

function toJob(job: z.infer<typeof jobWire>): MerchantReportJob {
  return {
    id: job.id,
    reportId: job.report_id,
    ...(job.report_name === undefined ? {} : { reportName: job.report_name }),
    status: job.status,
    ...(job.error_code === undefined ? {} : { errorCode: job.error_code }),
    ...(job.error_message === undefined ? {} : { errorMessage: job.error_message }),
    createdAt: job.created_at,
    ...(job.finished_at === undefined ? {} : { finishedAt: job.finished_at }),
  }
}

function toArtifact(artifact: z.infer<typeof artifactWire>): MerchantReportArtifact {
  return {
    type: artifact.type,
    fileName: artifact.file_name,
    contentType: artifact.content_type,
    sizeBytes: artifact.size_bytes,
    downloadUrl: artifact.download_url,
  }
}

/** JSON object type accepted by report parameters. */
export type ParsedMerchantReportJsonObject = MerchantReportJsonObject
