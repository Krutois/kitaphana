# Verified book import API and worker

The importer extends the existing PostgreSQL/Prisma application. It does not crawl book-detail pages, infer reading permission from a metadata entry, or fetch user-supplied URLs. Source acquisition and rights review happen before a trusted manifest is made available to the worker.

## Sources and manifests

The supported provider identifiers are `GUTENBERG` and `KAZAKH_VERIFIED`. Their version-1 manifests are `data/sources/gutenberg.json` and `data/sources/kazakh-verified.json`. Each manifest contains `provider`, `version: 1`, `generatedAt`, `metadataLicense` and a bounded `records` array. ISO timestamps accept explicit UTC offsets as well as `Z`.

Every record has a stable `externalId`, HTTPS `sourceUrl`, original `title`, ordered `authors`, an edition `languageCode` and a separate `rights` assessment. Unknown `publicationYear` remains null; a repository release date is not an original publication year. Optional descriptions, subjects and genres must describe the actual source record. No ratings, ISBNs, reviews or invented page counts are accepted by this strict manifest schema.

The rights assessment contains `status: METADATA_ONLY | AUTHORIZED`, `license`, optional `licenseUrl`, `jurisdiction`, `evidenceUrl`, `notes` and `checkedAt`. It is not a worldwide copyright warranty. `METADATA_ONLY` records cannot contain reading files.

Authorized files have `format: EPUB | PDF`, HTTPS original `url` for attribution, mandatory SHA-256 `sha256`, matching `mimeType` and `contentFile`. The latter is a namespaced relative path such as `gutenberg/pg1342.epub`, resolved only beneath `data/sources/files/`. The worker verifies the real path, rejects traversal/symlink escape, requires a regular file of 1–25 MiB and checks the exact original digest. It never downloads the attribution URL. Original EPUB/PDF bytes are copied to private storage without altering chapters, images, license text or typography.

EPUB validation enforces ZIP directory/entry/expansion limits, permitted resources and inert content. HTML5 doctypes and ordinary HTTPS attribution anchors are permitted; entities, external DTDs, scripts, event handlers, remote resources, stylesheet imports and executable/data schemes are rejected. EPUB frames retain the existing no-script sandbox. PDF files require a valid readable unencrypted PDF document, not only a filename or MIME claim.

## Schema and identity

- `BookSource` has a unique `(provider, externalId)` and links source URL, metadata license/checksum, original metadata and acquisition/import times to the existing book.
- `Book.importIdentity` provides canonical work/language/author identity. Punctuation, normalization and comma-form author names are normalized. A supplied curated identity is honored. Existing exact title/language/verified-author matches retain their IDs, shelves and progress.
- `BookRights` records source-level assessments and per-file permissions. A partial unique index prevents repeated source-level assessments. A later metadata-only assessment makes older files from that source unavailable. Administrative file revocation remains authoritative on reimport.
- `ImportJob` and `ImportItem` persist work, counters, errors, order, attempts and leases. Database checks require valid counter sums/ranges and an active lease for `RUNNING` jobs.

Source and canonical advisory transaction locks prevent concurrent jobs from duplicating a record. Author/genre links use idempotent upserts. Storage objects are digest addressed; an identical file cannot silently migrate to a different book.

## Authorization and HTTP contracts

All import endpoints require `ADMIN`, including reads. Mutations check the configured same-origin Origin, use persistent per-admin rate limiting, and return `Cache-Control: no-store`. No administrator-registration shortcut is added. Import JSON bodies are streamed with a 4 KiB maximum before parsing.

- `GET /api/admin/imports` returns `{data: Job[], sources: SourceSummary[]}`. History is bounded to the latest 50 jobs. A source summary is `{provider, available, metadataRecords, approvedContentRecords}`.
- `POST /api/admin/imports` accepts `{provider, mode: METADATA | APPROVED_CONTENT, limit: 1..1000}` and returns `{data: Job}` with HTTP 201. `METADATA` imports catalog facts only. `APPROVED_CONTENT` selects only explicitly authorized entries with approved cached files. A request queues durable items; it does not synchronously import hundreds of books.
- `GET /api/admin/imports/:id?page=1&pageSize=25&status=FAILED` returns `{data:{job,items},pagination:{page,pageSize,total,totalPages}}`. Page size is bounded to 100. The optional status is `PENDING | PROCESSING | SUCCESS | DUPLICATE | FAILED`.
- `POST /api/admin/imports/:id` accepts `{action: "PAUSE" | "RESUME"}` and returns `{data: Job}`. Pause persists `PAUSED`, removes the token/lease and returns interrupted items to `PENDING` under a job-row lock. Repeating PAUSE while paused, or RESUME while pending/running, is idempotent. Resume verifies the pinned snapshot checksum before making a paused job eligible. Terminal jobs return 409 `IMPORT_TERMINAL`; retry of a paused job returns 409 `IMPORT_PAUSED` and requires explicit resume first. Paused jobs are not claimed by workers.
- `POST /api/admin/imports/:id/retry` returns `{data: Job}`. It resets eligible failed/interrupted items, preserves successful/duplicate items and attempts, and recomputes real counters. A live lease returns HTTP 409 `IMPORT_BUSY`. A changed snapshot returns HTTP 409 `MANIFEST_CHANGED`: review and queue a new job instead of silently replaying a different manifest. Missing snapshots return 503 `SOURCE_UNAVAILABLE`.

`Job` exposes identity/provider/mode/status, requested limit, total, `processedCount`, `successCount`, `duplicateCount`, `failureCount`, actor ID, timestamps, lease expiration and safe last error. Worker tokens, private manifest paths and pinned manifest checksums are omitted. Item rows expose their external ID, ordinal/status/attempts, resulting book ID and bounded safe error fields. Database and source-file operational failures do not disclose credentials or private absolute paths.

Normal success/failure shapes remain `{data: ...}` / `{error:{code,message}}`. Validation errors are 400, unauthenticated 401, unauthorized/origin 403, missing job 404, conflicting state 409, oversized body 413, unsupported body 415, rate limit 429 and unavailable verified source 503.

## Worker operation and recovery

Run the real worker from the full project checkout, with the same database/storage environment as the application:

```text
node --import tsx scripts/import-worker.ts --once --batch-size 25
node --import tsx scripts/import-worker.ts --job <job-id> --once --batch-size 1
node --import tsx scripts/import-worker.ts --watch --batch-size 25
```

`--once` processes at most one bounded batch. `--watch` continues processing, waiting two seconds when there is no work. A web server does not start a hidden worker on an HTTP request. Keep one supervised worker running for the dashboard to advance; the pending state accurately represents queued work without an active worker.

Workers atomically acquire jobs with `FOR UPDATE SKIP LOCKED`, use a three-minute tokenized lease, heartbeat before each item, and fence item claim, book transaction and result writes against the current token. Expired `PROCESSING` items become pending on recovery. Raw timestamp comparisons explicitly use `NOW() AT TIME ZONE 'UTC'` because Prisma DateTime fields are UTC timestamps without time zone; a server in Asia/Almaty must not immediately expire a fresh lease. Transient database conflicts retry at most three times with bounded backoff. A lost lease cannot continue another worker's item or overwrite its result.

After each item, counters are computed from persisted states, not estimated progress. Between batches a job may return to `PENDING`. Fully processed jobs are `COMPLETED` when all entries succeeded or were duplicates, or `PARTIAL` when item failures occurred. `FAILED` represents a job-level configuration/snapshot error. Restarting after a crash is at-least-once: a book committed just before interruption can count as a duplicate on recovery, but is not duplicated.

Pause uses the same row lock as the book transaction's lease fence. An active book transaction may finish before the pause acquires the lock; no new book transaction can pass the old fence after pause commits. If pause falls between book commit and item-result recording, the item is replayed idempotently on resume and may count as a duplicate. All worker job-state writes require both the current token and `RUNNING`, so a stale worker cannot replace `PAUSED` with pending/failed/completed. A control response confirms persisted state rather than a transient browser flag.

## Public catalog and existing administration

Public book DTOs add safe `sources` and `rights` attribution fields. They never expose source cache paths, object keys or raw source payloads. Public availability and `AVAILABLE` filtering require an actual permitted public file. The reader/file/progress/bookmark endpoints independently enforce publication, file authorization, per-file rights and access policy; metadata-only entries have no operative Read action.

Existing editor/admin book management now supports `GET /api/admin/books?q=&page=1&pageSize=25` with stable server-side search/pagination. Its `{data:Book[],pagination}` keeps the existing array shape and includes author/genre IDs for editing. The default page size remains 200 for compatibility; the maximum is 200. `?options=1&limit=1000&q=` returns compact `{id,title,languageCode}` rows (maximum 1000) for upload/collection pickers without transferring hundreds of full book DTOs. Imported titles and author names retain their authentic text within the manifest bounds.

## Verification boundary

Schema validation and source-file validation do not prove a successful import or reading experience. The lead applies migrations, runs a small original-content slice and verifies opening/navigation/resume before a 500-record job. Actual counts, failures, idempotence and browser results belong in `REAL_LIBRARY_TEST_REPORT.md`. External SMTP/S3/Docker and jurisdiction-wide publication remain separately configured-environment checks.
