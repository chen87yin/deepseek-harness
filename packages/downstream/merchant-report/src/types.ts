/** Host and browser types for merchant report generation. */

import type { Branded } from '@deepseek-ai/dsh-brand'

/** Session identity carried by report artifact materialization requests. */
export type MerchantReportSessionId = Branded<'SessionId'>

/** A Remote-safe JSON value accepted by report parameter schemas or frozen values. */
export type MerchantReportJsonValue =
  | null
  | boolean
  | number
  | string
  | readonly MerchantReportJsonValue[]
  | { readonly [key: string]: MerchantReportJsonValue }

/** A JSON object accepted by report parameter schemas or frozen parameter values. */
export type MerchantReportJsonObject = { readonly [key: string]: MerchantReportJsonValue }

/** One enabled report sample and the tenant's shared selection state. */
export interface MerchantReport {
  /** Stable report identity, preserved as a string. */
  readonly id: string
  /** User-facing report name. */
  readonly name: string
  /** Optional report description. */
  readonly description?: string
  /** JSON Schema 2020-12 object that describes report parameters. */
  readonly parameterSchema: MerchantReportJsonObject
  /** Client display order supplied by the server. */
  readonly sortOrder: number
  /** Whether the current tenant has enabled this report. */
  readonly selected: boolean
}

/** One shop available to the current tenant. */
export interface MerchantShop {
  /** Stable shop identity, preserved as a string. */
  readonly id: string
  /** User-facing shop name. */
  readonly name: string
  /** Current server lifecycle state. */
  readonly status: string
  /** Platforms connected to this shop. */
  readonly platforms: readonly string[]
}

/** Report job lifecycle state. */
export type MerchantReportJobStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELED'

/** One report job row without detail fields. */
export interface MerchantReportJob {
  /** Stable job identity. */
  readonly id: string
  /** Report identity snapshotted by the job. */
  readonly reportId: string
  /** Report name snapshotted by the job, when available. */
  readonly reportName?: string
  /** Current job state. */
  readonly status: MerchantReportJobStatus
  /** Stable backend failure code. */
  readonly errorCode?: string
  /** Sanitized backend failure message. */
  readonly errorMessage?: string
  /** ISO-8601 submission time. */
  readonly createdAt: string
  /** ISO-8601 completion time. */
  readonly finishedAt?: string
}

/** One page of tenant report jobs. */
export interface MerchantReportJobPage {
  /** Jobs newest first. */
  readonly records: readonly MerchantReportJob[]
  /** Total matching jobs. */
  readonly total: number
  /** Applied one-based page number. */
  readonly pageNumber: number
  /** Applied page size. */
  readonly pageSize: number
}

/** Artifact formats returned for a successful report job. */
export type MerchantReportArtifactType = 'HTML' | 'MARKDOWN' | 'JSON'

/** One downloadable report artifact. */
export interface MerchantReportArtifact {
  /** Artifact format. */
  readonly type: MerchantReportArtifactType
  /** Suggested file name. */
  readonly fileName: string
  /** MIME type. */
  readonly contentType: string
  /** File size in bytes. */
  readonly sizeBytes: number
  /** Direct download URL. */
  readonly downloadUrl: string
}

/** Request to save one downloaded artifact into a Session's local report directory. */
export interface MerchantReportArtifactMaterializeRequest {
  /** Session whose conversation will receive the file reference. */
  readonly sessionId: MerchantReportSessionId
  /** Completed report job whose authoritative artifact record is materialized. */
  readonly jobId: string
  /** Artifact format to select from the job detail. */
  readonly artifactType: MerchantReportArtifactType
  /** Suggested artifact file name. */
  readonly fileName: string
}

/** Local file written for a report artifact. */
export interface MerchantReportArtifactMaterialization {
  /** Local path that the conversation file-reference source can cite. */
  readonly path: string
}

/** One report job with frozen inputs and available artifacts. */
export interface MerchantReportJobDetail extends MerchantReportJob {
  /** Parameters frozen when the job was submitted. */
  readonly parameterValues: MerchantReportJsonObject
  /** Shop identities frozen when the job was submitted. */
  readonly shopIds: readonly string[]
  /** ISO-8601 start time, when execution began. */
  readonly startedAt?: string
  /** Available report artifacts. */
  readonly artifacts: readonly MerchantReportArtifact[]
}

/** Request body for creating one report job. */
export interface MerchantReportSubmit {
  /** Tenant-scoped idempotency key reused across retries of the same request. */
  readonly requestId: string
  /** Selected enabled report identity. */
  readonly reportId: string
  /** At least one enabled shop identity. */
  readonly shopIds: readonly string[]
  /** Parameters matching the report schema. */
  readonly parameters: MerchantReportJsonObject
}

/** Immediate acceptance of a submitted report job. */
export interface MerchantReportJobAccepted {
  /** Stable job identity. */
  readonly taskId: string
  /** Initial job state. */
  readonly status: 'QUEUED'
  /** ISO-8601 submission time. */
  readonly createdAt: string
}

/** Query accepted by the report job list. */
export interface MerchantReportJobListRequest {
  /** Optional exact job status. */
  readonly status?: MerchantReportJobStatus
  /** One-based page number. */
  readonly pageNumber?: number
  /** Page size from 1 through 100. */
  readonly pageSize?: number
}

/** Successful value or a stable report-service failure. */
export type MerchantReportResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
    readonly ok: false
    /** Stable local or backend error code. */
    readonly code: string
    /** User-readable failure message. */
    readonly message: string
    /** HTTP status when the failure came from a response. */
    readonly status?: number
  }
