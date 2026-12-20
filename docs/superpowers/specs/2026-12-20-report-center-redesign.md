# Report Center Redesign Design

English | [中文](2026-12-20-report-center-redesign.zh.md)

Status: implemented.

## Intent

Rework the merchant report center around the fields the existing API already returns, make report generation use one shop, and give users a way to add generated artifacts to a conversation.

## API Facts

The design must not invent data the API does not provide.

- `GET /report-tasks` returns `id`, `name`, `description`, `parameterSchema`, `sortOrder`, and `selected`. There is no category, report type, icon, output list, or latest-run field.
- `GET /shops` returns `id`, `name`, `status`, and `platforms`. `status` is a string; only `ENABLED` shops are selectable.
- `GET /report-jobs` returns `id`, `reportId`, `reportName?`, `status`, `errorCode?`, `errorMessage?`, `createdAt`, and `finishedAt?`. Shop, parameter, and artifact data are not present.
- `GET /report-jobs/{id}` adds `parameterValues`, `shopIds`, `startedAt?`, and `artifacts`. Artifacts carry `type`, `fileName`, `contentType`, `sizeBytes`, and `downloadUrl`.
- `POST /report-jobs` accepts `requestId`, `reportId`, `shopIds`, and `parameters`. `shopIds` is an array.
- Status values are `QUEUED`, `RUNNING`, `SUCCEEDED`, `FAILED`, and `CANCELED`. Status changes only after an explicit refresh.

## Decisions

- The shop picker is single-select. On submit it sends `shopIds: [selectedShopId]`.
- Timed report generation adds no source marker to the run history.
- The catalog list shows only report name, description, and enabled state.
- The report detail shows the enable switch and the fields derived from `parameterSchema`. It does not show a latest-run summary, because the API has no authoritative per-report latest-run value.
- The generation sheet renders only fields supported by the parameter mapper. It adds no date presets.
- The run history list shows report name, submitted time, duration, and status. The detail shows shops, parameters, and artifacts after loading `getJob`.
- The create entry exposes two future paths, dialogue creation and timed generation. They are navigation entries, not new report configuration forms.

## User Flows

### Report library

The page keeps a stable list plus detail layout. A selected row does not shift the list column.

- The list uses one neutral document icon for every report.
- Each row shows name, description, and an `已启用` or `未启用` tag.
- Search filters the full catalog on the client.
- `仅看已启用` filters to `selected === true`.
- The detail shows the report name and description, an enable switch, and the shop and parameter requirements derived from the schema.
- The primary action is `生成报表`. It is disabled with an explanation until the report is enabled.

### Generate report

The generation view is a right-side sheet.

- Shop selection is a radio list. Disabled shops remain visible and marked `不可选`.
- Parameters are rendered by `parameterFields`. Unknown schema nodes keep the existing JSON fallback.
- The footer shows a summary of the report, the selected shop, and the entered values.
- A failed submit retains the form values and the existing `requestId`.
- Success selects the new job in the run history view.

### Run history

The view is a table plus detail panel.

- Status filters use the existing status enum and manual refresh.
- Duration is computed from `createdAt` and `finishedAt`; missing `finishedAt` shows `—`.
- The detail resolves shop IDs to names through the loaded shop catalog.
- Artifacts offer preview, download, and add-to-conversation actions.

### Create report entries

The header exposes a split `创建报表` action.

- `通过对话创建` opens a new conversation with a prefillable report request.
- `定时生成` opens the existing automation task page.

The two entries are future integration points. The report center itself does not model report configuration for either path.

### Add generated content to a conversation

Each artifact row exposes `添加到对话`.

- `添加到当前对话` saves the artifact to a local file and inserts an existing `@path` file reference into the current composer draft.
- When no editable current conversation exists, the action reports failure and leaves the artifact unchanged.
- `仅下载文件` keeps the existing direct download behavior.
- The client does not copy remote artifact bytes into the message. It materializes the artifact as a local file, then reuses the existing file-reference mechanism.

## Non-goals

- Scheduled report execution in this package.
- Automatic job polling.
- A report-configuration editor for future dialogue or timed creation.
- A new reference or attachment mechanism.
- In-app HTML execution.
- Persisting report generation drafts.

## Ownership Boundary

Runtime code changes stay under `packages/downstream`.

- Host changes belong in `packages/downstream/merchant-report`.
- Client changes belong in `packages/downstream/merchant-report-ui`.
- Bundle changes belong in `packages/downstream/merchant-report-bundle`.
- Unavoidable upstream edits must be represented as ordered `upstream-patches` entries. This design currently targets no upstream runtime edit.

## Implementation Decisions

- `materializeArtifact` takes the Session ID, job ID, artifact type, and file name, reloads the authoritative artifact URL, downloads only from the API origin plus configured artifact origins with bounded redirects and bytes, writes a non-overwriting `.dsh/reports` file, and returns the local path inserted through the existing conversation reference API.
- Dialogue creation uses the existing new-Session shell action, and timed generation uses the existing main-panel navigation to the automation task page.
