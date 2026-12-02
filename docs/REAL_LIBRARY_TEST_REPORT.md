# Real library verification

Status: the 50,006-source-book checkpoint is verified. The final combined nine API/integrity/performance/scale scenarios and 22 standalone desktop/mobile browser scenarios passed. Exact scope, initial failures, corrections and limitations are recorded below.

## Scope and contracts

This increment extends the existing application. Production APIs, storage, rights checks and the reader must be exercised directly; test-only snapshots are allowed only for isolated validator unit tests and are explicitly identified as fixtures.

Manifest v1 providers are `GUTENBERG` and `KAZAKH_VERIFIED`. Each record retains a source ID/URL, actual bibliographic metadata and a separate rights decision with license, jurisdiction, evidence, notes and check date. Approved files refer only to cached source bytes under `data/sources/files` and require a matching SHA-256. Metadata-only records never imply text permission.

Admin import operations are `GET/POST /api/admin/imports`, `GET /api/admin/imports/:id` and `POST /api/admin/imports/:id/retry`. Jobs are durable and processed in bounded worker batches. The worker is an actual process or the exported production `runImportBatch`, rather than a fake HTTP implementation.

## Phased test plan

1. **Manifest and identity unit checks.** Validate strict provider/record shapes, required attribution/rights evidence, external IDs, source URLs, nullable unknown publication years, supported original-language codes and noninvented optional fields. Reject traversal, absolute paths, URL-encoded path bypasses, executable/remote file references and wrong checksums. Verify stable canonical identity with the actual helper contract. Fixtures contain conspicuous test-only names and never enter the production database.
2. **Five-book content slice.** Import several source-verified original EPUBs through the real admin workflow and worker. Confirm successful counts, stable source IDs, approved rights records, actual file checksums, authentic chapter headings and source attribution. Open at least one real multi-chapter EPUB in the browser, navigate actual TOC entries, bookmark the initial location, change typography/theme, preserve a CFI across viewport changes, reload and continue in another authenticated browser context. Existing real PDF verification is retained; do not count a development PDF as a new genuine source edition.
3. **Job safety and durability.** Check anonymous/user denial and ADMIN permission. Create a small job, process one bounded batch, stop/resume via a subsequent independent worker invocation, and verify counters agree with item states. Reimport the same source IDs and confirm no duplicate books/files. Retry eligible failed items without replaying successful items or resetting unrelated jobs. Worker ownership/leases must prevent double application. Invalid or disallowed source content must produce a durable actionable failure instead of making a readable record.
4. **Scale and integrity.** After the slice passes, verify actual imported-book counts toward 500 and report readable, metadata-only, Kazakh-language and failed counts separately. Confirm unique provider/external IDs, canonical identifiers and source attribution. Iterate server pagination, compare counts with the database and check every imported detail API and rendered details route with bounded local concurrency. Search by a known real title/author and filter by original language, genre and availability. Do not assert that foreign-language records are Kazakh translations.
5. **Reader/access/UI regression.** Metadata-only books have no operative Read action and reader access is refused. Approved private files require a valid session and rights; revocation takes effect. Verify desktop/mobile catalog and admin import progress/history/error/retry UI, without using API calls to substitute for the UI action being tested. Report unsupported browser settings, untested providers and performance measurements honestly.

## Planned commands

- Isolated import units: `node node_modules/vitest/vitest.mjs run --config tests/imports/vitest.config.ts`.
- Scoped actual import API integration: `node node_modules/@playwright/test/cli.js test tests/e2e/imports-api.spec.ts --project=api`.
- Scoped real-book browser checks: `node node_modules/@playwright/test/cli.js test tests/e2e/imports-ui.spec.ts --project=desktop --project=mobile`.
- Full lint/typecheck/build and existing regression checks remain coordinated by the lead to avoid changing or rebuilding the live server during browser execution.

## Actual results

Executed in this continuation: `node node_modules/vitest/vitest.mjs run --config tests/imports/vitest.config.ts` — **3 files, 45 tests passed**, exit 0, 4.65 seconds. These validate the current manifest, canonical identity, cached-file boundaries and import service preparation through isolated test fixtures. Vite emitted a non-failing future native-config warning.

Latest scoped unit execution after the coordinated EPUB validator update: **4 files, 53 tests passed**, exit 0, 21.95 seconds. This includes the new original-content boundary cases: an inert HTML doctype and HTTPS citation anchor are accepted without changing bytes; internal/external DTD entities, scripts/events, remote stylesheets/images and CSS remote resources are rejected.

Created actual HTTP/CLI integration scenarios in `tests/e2e/imports-api.spec.ts`: ADMIN-only controls and request validation, one-item process pause/resume, idempotent source/file upserts, lease fencing and recovery, targeted failed-item retry and manifest-pin failures. They operate on jobs owned by temporary local QA users, retain genuine imported books and never change source manifests. A separately authorized rights test temporarily revokes one genuine file assessment and restores exactly its previous status in `finally` before browser execution.

Created desktop/mobile browser cases for an actual Alice edition (PG11), an actual source PDF (PG21076), source attribution and file digest, authentic chapter navigation, initial bookmarks, font/family/theme changes, progress reflow near the same passage, fullscreen where supported, mobile native touch pagination and cross-context resume. The admin case creates a job through the real form, processes it with the real CLI and exercises the actual retry button after injecting a failure only into that test-owned job. The scale check validates actual counts, uniqueness, pagination/search and every imported detail API plus rendered route with bounded local concurrency.

The HTTP/CLI and browser cases were executed after migrations and the verified first content slice with the background watch worker paused. Actual outcomes, focused reruns and initial scale verification appear in the dated checkpoint below.

## Limitations and reporting rules

Do not claim authenticity from a successful download alone: source metadata and the exact stored bytes must remain attributable. Do not infer global distribution rights from a US public-domain label. SMTP, production S3, Docker and Lighthouse remain separate configured-environment checks unless explicitly executed. Final counts will describe the actual database, not the requested target or manifest size alone.

## Verified checkpoint — 2026-11-14

The local PostgreSQL and Next development server were restarted; `/en` returned HTTP 200. Independent `npm run import:status` confirmed 506 genuine source-linked records: 500 Gutenberg and 6 Kazakh records, 6 readable (5 EPUB and 1 PDF), 500 metadata-only and 0 failed import items. These are database counts, not manifest targets.

- Isolated import units: 4 files, 53 tests passed, 6.17 seconds.
- Actual HTTP/CLI import integration: 5 tests passed, 35.9 seconds. This exercised permission/CSRF rejection, bounded batches, process restart, source/file deduplication, UTC lease fencing/recovery, targeted retries, pinned manifest failure, and temporary rights revocation with restoration.
- Desktop and mobile browser coverage: all 8 distinct scenarios passed across the initial run and focused reruns. Initial run passed desktop EPUB, both PDF cases and both metadata-only cases. The two admin cases subsequently passed together in 41.7 seconds after adapting the history assertion to the actual persisted duplicate counter. The mobile EPUB case subsequently passed in 22.3 seconds, including a native CDP touch swipe, persistent CFI, bookmark and another browser-context resume.
- The initial mobile swipe failure was a test coordinate error: an EPUB iframe contains many horizontal columns and was 15,210 pixels wide; the generated touch was outside the 390-pixel viewport. The test now uses the visible intersection and asserts that the hit-test target is the iframe. It retains the requirement that the persisted CFI changes. Temporary event instrumentation was removed.
- Exhaustive initial scale check: 1 integration test passed in 3.5 minutes. All 506 imported detail APIs and rendered HTML pages were checked at concurrency 2, with exact title/identity, safe serialized fields and permitted-file checks. Every public pagination result was traversed with no repeated IDs and a matching total; title/author searches and Kazakh-language filtering passed.

For later checkpoints `IMPORT_EXPECTED_MIN` sets the actual minimum count and optional `IMPORT_DETAIL_SAMPLE` bounds HTML/API detail checks. Omitting the latter retains exhaustive detail checking. Sampling is reported explicitly and never represented as checking every detail page. Existing pagination/count/source checks still cover the full catalog.

## Verified 5,006-record checkpoint — production server

`IMPORT_EXPECTED_MIN=5000 IMPORT_DETAIL_SAMPLE=30` was used against local `next start` after the lead's production build. Database counts were 5,006 source-linked genuine books (5,000 Gutenberg plus 6 Kazakh), 6 readable and 5,000 metadata-only, with 0 failed import items. There were 5,010 total database books; legacy unrelated data is excluded from the genuine source count.

- Actual integrity/search test passed in 1.6 seconds: no orphan sources, duplicate provider IDs or imported readable records without an authorized file assessment. Eighteen real search requests measured median 35 ms, p95/max 861 ms, including the initial cold request. Test-runner RSS was 143,577,088 bytes; this does not measure server peak memory.
- Scale validation passed in 41.2 seconds: 30 deterministically distributed imported API/HTML detail pairs, every public pagination page (48 records per page), exact total/unique IDs, complete imported-ID coverage, and title/author/Kazakh search assertions. Detail checks were sampled, not exhaustive at this checkpoint.
- Two prior attempts passed detail/pagination checks but encountered ECONNRESET at the first search after thousands of synchronous per-record assertions. The identical title search passed on a fresh HTTP context in 94 ms. The final scale test uses a fresh independent search connection without retrying or relaxing assertions. Missing IDs and source validity are now asserted as aggregates, preserving full-catalog checks while avoiding excessive synchronous assertion overhead.

## Verified 20,006-record checkpoint — standalone production server

Database and source integrity checks passed against the rebuilt standalone server: 20,006 source-linked books, 20,006 unique source records, 20,010 total database books, 6 readable, 20,000 metadata-only, 6 Kazakh records and 0 failed import items. Eighteen actual searches measured median 67 ms and p95/max 110 ms; integrity/performance test passed in 1.3 seconds. Runner RSS was 153,636,864 bytes, not server peak memory.

Scale validation passed in 35.8 seconds with 30 distributed real API/HTML detail pairs, exhaustive public pagination/ID coverage, source validity/uniqueness, exact totals, full-title search, author search and Kazakh filters. An initial attempt assumed PG11 would appear on the first 12 Carroll results; at this scale there are more matching editions. The test now traverses every author-search page and retains the requirement that the exact PG11 identity is returned. This was a test pagination assumption, not evidence of a missing book.

## Persisted pause/resume verification

The new real pause/resume API scenario passed in 7.6 seconds. It processed a genuine source record with the CLI, assigned a synthetic live lease only to the test-owned remaining item, paused twice, verified durable PAUSED status and lease invalidation, invoked a separate real CLI process and verified no item/counter advancement, resumed twice and completed the job. Terminal pause/resume returned 409; a request without the required origin returned 403. This verifies lease-state fencing, not the exact concurrent gap between a real worker book commit and its item-result commit; that narrow race was not injected or claimed tested.

The updated admin browser workflow passed on desktop and mobile together in 27.0 seconds. Actual Pause/Resume buttons, database PAUSED status, zero progress while a real worker was invoked, subsequent completion and failed-item retry were verified. The first UI attempt used an ambiguous status locator because a transient notification and the main job status both expose role=status; the final test scopes the main persisted job status explicitly.

An actual standalone file-access regression was discovered: revocation correctly denied access and the decision was restored, but reading file bytes after restoration failed. The lead identified a production local-storage configuration guard and is correcting the explicit local standalone startup path. Reader/file verification on the corrected standalone server remains pending; earlier development-server reader evidence remains valid only for that environment.

## Corrected standalone local-file verification and legacy regressions

After the lead enabled the explicit loopback-only local standalone storage configuration, the focused rights-revocation/restoration API test passed in 2.8 seconds and the complete eight-scenario genuine admin/reader suite passed in one fresh run (1.3 minutes). This verifies actual authorized file bytes and EPUB/PDF rendering on the standalone production server, including mobile native swipe and resume.

Legacy reader cases now use Gutenberg PG11 Alice and PG21076 Euclid, original TOC/text, and actual file IDs. Four desktop/mobile legacy reader cases passed. The legacy admin CRUD/moderation/upload test passed in 2.9 seconds with original Alice EPUB bytes and its actual source/license description. The generated educational fixture is no longer a prerequisite. Catalog search/filter regression uses the verified Alice fantasy genre and preserves both URL parameters.

The broader legacy UI run initially passed 13/14 cases but exposed a real Kazakh homepage hydration error; three repeated mobile runs reproduced it. A temporary development server on port 3001 produced the exact React diff: `BookCard` language text was `ағылшын тілі` on the server but `en` in Chromium. This is an Intl.DisplayNames environment difference, rather than a count mismatch. The frontend owner received the exact finding; production verification after its fix is pending. The diagnostic server was stopped and its traces retained. No hydration assertions were suppressed.

## Final standalone browser regression after language-label fix

The frontend replaced environment-dependent language names with deterministic localized labels and a source-language-code fallback. Three consecutive mobile public-page runs passed (23.3 seconds total), each checking Kazakh, Russian and English pages with the original strict hydration-error assertion. The full combined browser regression then passed **22/22 cases in 2.1 minutes** on the rebuilt standalone server: 11 desktop and 11 mobile. This includes all eight genuine import/admin/reader scenarios, four retargeted legacy EPUB/PDF reader cases, public locale/layout checks, 320px layout, anonymous account protection and real Alice/genre URL filtering. The earlier hydration failure is resolved by this executed evidence; no hydration warning was suppressed.

Fifty-thousand-record validation is pending the lead's completed import checkpoint. Browser tests do not establish that target or a larger readable-book count.

## Legacy API compatibility on the expanded catalog

The selected legacy catalog/auth/library/review/upload API suites exercised 10 distinct scenarios successfully across the initial and focused reruns. Readable-file prerequisites now use the real server-side `availability=AVAILABLE` filter, because recently imported metadata-only records legitimately fill the newest-results page. Assertions for anonymous private-file rejection, invalid file-format progress, another account's isolation and original PDF bytes remain intact.

One repeat-suite chunked-upload request encountered a write ECONNRESET; the unchanged focused case subsequently passed in 87 ms, returning actual HTTP 413 with BODY_TOO_LARGE, and the same case passed in the initial suite. This transport transient was not converted into a successful HTTP assertion or suppressed. The new full import API suite is intentionally deferred until the 50k worker completes because its setup requires no unrelated pending/running import jobs.

## Admin manager measured during the final metadata import

A disposable QA ADMIN authenticated through the real login route and was removed afterward. With approximately 46,262 published genuine/legacy factual catalog entries visible while import writes continued, three actual `/api/admin/imports` responses completed in 432, 121 and 166 ms including JSON receipt. Two actual job-detail pages completed in 67 and 29 ms, with a persisted 1,000-item job and at most 25 returned items per page. Lists were bounded to 50 jobs, totals/counters were internally consistent, and responses contained no worker tokens, snapshot paths/checksums or private storage keys. The test passed in 4.2 seconds. These are measured under import load, not stable-final counts.

Storage was 35,981,757 bytes across all preserved database files (including archived legacy assets); this differs deliberately from counting only the six genuine readable editions. Stable final SQL/API storage equality will be checked with `IMPORT_STABLE_COMPARE=true` after import completion.

## Final verified 50,006-record checkpoint

The final combined command completed with exit 0: **9/9 scenarios passed in 9.4 minutes** on the standalone production server, after the import worker completed and with no background watch worker. The scope was the six real import API scenarios, actual admin manager summary/detail/storage verification, database integrity/search timing, and scaled catalog verification. The final scale scenario passed in 7.8 minutes.

Verified database counts:

| Metric                                                         |     Actual |
| -------------------------------------------------------------- | ---------: |
| Genuine books with verified source records                     |     50,006 |
| Unique source records                                          |     50,006 |
| Gutenberg records                                              |     50,000 |
| Verified Kazakh metadata records                               |          6 |
| Readable source-linked editions                                |          6 |
| Metadata-only source-linked books                              |     50,000 |
| Failed import items                                            |          0 |
| All database books, including preserved legacy data            |     50,010 |
| Published non-sample catalog records returned by admin summary |     50,009 |
| Stored bytes across all preserved files                        | 35,981,757 |

The six genuine readable editions are five original EPUBs and one original PDF. All-file storage totals include six EPUB objects and two PDF objects because archived legacy files were preserved; those extra files do not inflate the genuine readable count. The generated educational book is DRAFT, and no user references or stored files were deleted.

The scale test fetched **30 distributed real detail API/HTML pairs**, not every 50,006 detail page. It traversed **all 1,042 public catalog pagination pages** at 48 records per page, verified exact totals, no repeated IDs, and the presence of every source-linked published book. Full source-ID uniqueness, HTTPS attribution, metadata checksum/license fields, complete title and paginated author search, and Kazakh-language filtering passed. Source queries selected only required audit fields, and HTTP response buffers were disposed after inspection. The 506-record checkpoint earlier checked every detail page exhaustively.

SQL checks found no orphan sources, duplicate provider/external IDs or imported readable books without an authorized file assessment. Eighteen actual search requests measured **median 181 ms, p95/max 258 ms**. This is a small local sequential measurement, not a concurrent load test. Runner RSS was 143,204,352 bytes for the integrity/performance scenario; it is not the server's peak memory or the exhaustive traversal peak.

At the stable final checkpoint, admin summary responses took **292/86/120 ms**, and two paginated job-detail responses took **54/87 ms**. Summary storage and published non-sample totals matched independent database queries. Job lists were bounded to 50, item pages to 25, and private worker tokens, snapshot paths/checksums and storage keys were absent from responses. All six import API scenarios passed together, including the real file revocation/restoration check on standalone.

The lead independently repeated the completed 50k stage: exit 0 reused all completed shards, retained exactly 50,000 Gutenberg source records and emitted no new processing lines (checkpoint 2026-11-14T18:41:39Z). This is lead-executed whole-stage resume/idempotency evidence; the tester's API cases separately verified source/file deduplication and item retry behavior.

## Final limits

- Readable-book availability is six verified editions. The targets of 100, 1,000 and 5,000 readable books were not reached or represented as existing content.
- Full public pagination and all imported identities were checked at 50k; rendered detail pages were sampled at that scale.
- The synthetic owned-lease pause scenario does not establish the precise concurrent commit-window race for a live worker. No production test hooks were injected.
- Production external S3/SMTP, Docker runtime and external-source licensing beyond the specifically reviewed cached editions were not tested in this local run.
- Historical transient transport failures and their focused outcomes are recorded above; they were not converted into successful HTTP assertions.
