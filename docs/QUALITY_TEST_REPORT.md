# Quality verification checkpoint

Status: final lead-executed revalidation on 2026-11-17 passed 32 distinct API scenarios and 54 distinct browser scenarios. Eight duplicate mobile-project matrix cases were intentionally skipped, not counted as passed. The final section distinguishes lead execution from the earlier specialist run.

## Baseline actually executed by QA

On the original standalone build, with the pinned Kazakh manifest:

```powershell
$env:KAZAKH_READING_MANIFEST='data/sources/snapshots/kazakh-reading/b8d7d1ae3a8b3150dedf58abee8928883e152659e3fc25a3c4ce1d3c7b011a4f.json'
node node_modules/@playwright/test/cli.js test tests/e2e/api.spec.ts tests/e2e/admin-api.spec.ts tests/e2e/recovery-api.spec.ts tests/e2e/kazakh-api.spec.ts --project=api
```

Actual result: **14 passed, 1 failed**, 31.9 seconds, exit 1. Failure: `api.spec.ts:128`, oversized chunked JSON, `Error: write ECONNRESET`. It did not produce the required observed HTTP 413 response in this run and is not counted as passed. All authentication/session, authorization/Origin, real file/progress, favorites/library, reviews, password/email recovery and both Kazakh source-fidelity cases passed. All nine required Kazakh letters were found in original literary sources. Disposable QA users were cleaned up.

Baseline static/build checks and the 21/24 browser baseline were executed/reported separately by the lead. They are not represented here as QA-executed commands. See `QUALITY_AUDIT.md` / `FINAL_QUALITY_REPORT.md` for lead evidence and baseline failures.

## Added quality tests

- `tests/e2e/quality-progress-api.spec.ts`: real-device initial/update CAS races; stale/missing token denial; monotonic timestamps; cross-account draft rejection; malformed CFI; actual PDF progress/bookmark bounds; corrupt PDF upload rejection; two uploaded PDFs with different lengths and deliberately contradictory shared book metadata; rate-window enforcement in three real SQL transaction time zones; legacy budget preservation; actual authorized file byte ranges and HEAD behavior.
- `tests/e2e/quality-reader-ui.spec.ts`: OLED and real chapter controls; keyboard focus mode; PDF zoom, fit and text selection; closed-context recovery after failed position saves; explicit two-device conflict resolution; account-scoped local journals; visible beginning-to-end reading of a short actual Kazakh work.
- `tests/e2e/quality-layout-ui.spec.ts`: eight explicit widths (320, 375, 390, 430, 768, 1024, 1440, 1920), three locales, public/account/admin/reader pages, document overflow, hydration errors, reduced motion, keyboard-visible focus and real screenshots. This matrix intentionally executes only in the desktop project because it explicitly sets every viewport; duplicate mobile-project matrix cases are skipped and are not counted as successful checks.

Preparation checks: Prettier and scoped ESLint completed with exit 0. Global TypeScript initially observed unfinished frontend source errors while that agent was implementing, then completed with exit 0 once the source stabilized. No production files were modified by QA.

## Quality execution on 2026-11-17

The lead supplied READY for the rebuilt standalone server before execution. The following actual command completed with **10/10 PASS**, 15.1 seconds, exit 0:

```powershell
node node_modules/@playwright/test/cli.js test tests/e2e/quality-progress-api.spec.ts --project=api --output=test-results-quality-api --reporter=list
```

All concurrent-device CAS, monotonic timestamps, stale/missing token rejection, cross-account progress/bookmark rejection, actual PDF validation/file-specific page bounds, three SQL time zones, preserved legacy rate budget and authentic authorized byte-range scenarios passed.

Earlier implementation checks on 2026-11-15 passed nine API cases and failed an overstrict wire `Content-Length` assertion. Actual response diagnosis established that Next sends the exact partial bytes and `Content-Range` using valid HTTP chunked framing, even when `Accept-Encoding: identity` is requested. The corrected test still requires exact source bytes, exact ranges and total, `Accept-Ranges`, and either a matching Content-Length or chunked framing. HEAD must have an empty body; ranged HEAD must expose the exact total in `Content-Range`. No transport retry was added. A separate initial per-file PDF fixture failure was corrected by explicitly declaring the fixture readable after its actual authorized file uploads, rather than bypassing the application's intentional metadata-only access gate.

The eight-width matrix also passed during the earlier run; it is being repeated on the current build. Reader results from that interrupted earlier run are not claimed.

## Browser command running

```powershell
node node_modules/@playwright/test/cli.js test tests/e2e/quality-progress-api.spec.ts --project=api
node node_modules/@playwright/test/cli.js test tests/e2e/quality-reader-ui.spec.ts tests/e2e/quality-layout-ui.spec.ts --project=desktop --project=mobile
```

Fixtures are created only in the local database and clean up their own IDs. Real existing source books, files, user accounts and progress are preserved. Original CC0 PDF validation fixtures are explicitly marked as QA data and removed after each test.

## Limits

Browsers are Chromium desktop and mobile viewport/touch emulation, not physical iOS Safari. Selective failed-save request interception simulates a transient save-endpoint/network failure while permitting reader/file GETs; it is not an assertion that every reader asset remains available during a total offline browser restart. Closed-context recovery uses the browser's persisted storage state. Manual screen-reader and concurrent public load testing remain separate checks.

## Final lead-executed verification — 2026-11-17

The specialist hit its usage limit before rerunning the corrected reader test assumptions. The lead continued execution rather than attributing unexecuted results to QA. The Page spinbutton is labelled `Page / <actual count>`, so the test now matches `/^Page\b/`. PDF 200% is compared against actual 100%, not against fit-to-width, which can legitimately exceed 200% on a wide viewport. These corrections retain actual page persistence/zoom assertions.

The final source was built successfully before these commands. Production remained running from that build throughout execution.

```powershell
$env:KAZAKH_READING_MANIFEST='data/sources/snapshots/kazakh-reading/b8d7d1ae3a8b3150dedf58abee8928883e152659e3fc25a3c4ce1d3c7b011a4f.json'
node node_modules/@playwright/test/cli.js test tests/e2e/api.spec.ts tests/e2e/admin-api.spec.ts tests/e2e/recovery-api.spec.ts tests/e2e/kazakh-api.spec.ts tests/e2e/quality-progress-api.spec.ts tests/e2e/imports-performance-api.spec.ts --project=api --output=test-results-quality-delivery-api --reporter=list
node node_modules/@playwright/test/cli.js test tests/e2e/quality-reader-ui.spec.ts tests/e2e/quality-layout-ui.spec.ts tests/e2e/ui.spec.ts tests/e2e/reader-ui.spec.ts tests/e2e/kazakh-ui.spec.ts tests/e2e/account-ui.spec.ts tests/e2e/admin-ui.spec.ts --project=desktop --project=mobile --output=test-results-quality-delivery-ui --reporter=list
node node_modules/@playwright/test/cli.js test tests/e2e/api.spec.ts --project=api --grep 'oversized chunked' --repeat-each=10 --output=test-results-quality-body-repeat --reporter=list
node node_modules/@playwright/test/cli.js test tests/e2e/imports-api.spec.ts --project=api --output=test-results-quality-import-api --reporter=list
```

Results: **26/26 API PASS (1.1m)**; **46 browser PASS, 8 intentional skips (5.1m)**; oversized-body **10/10 repeated PASS (35.6s)**; import API **6/6 PASS (33.3s)**. All exited 0. Actual traces/screenshots use separate output directories to avoid artifacts colliding between independent suites. The 46 successful browser scenarios include the eight-width/192-route matrix and real desktop/mobile account/admin/catalog/EPUB/PDF flows, explicit conflict choice, closed-context local draft recovery, account separation and visible first-to-last reading of a genuine Kazakh poem. A rapid synchronous double activation sends exactly one real bookmark POST and creates one actual stored bookmark on both desktop and mobile. Existing Kazakh reader tests navigate away, reload, then activate the stored bookmark and verify its original CFI is restored; original text SHA and all nine Kazakh letters are verified by the API suite.

Final matrix screenshots now wait for actual `#work-source` Kazakh text and disappearance of the loading message. Designer re-reviewed ready 320/390/1440px images and closed empty development collection, long-cover clipping and premature-capture evidence gaps. One 320px screenshot caught a temporary published PDF test fixture while the independent API suite ran. After all import tests, the lead confirmed zero `QA original PDF` books, 50,038 source records and zero PENDING/RUNNING import jobs, then repeated the isolated 320px matrix: 1/1 PASS, 12.7s. Its clean screenshot supersedes the transient fixture capture. The extra 24 page visits are not counted as new distinct scenarios.

Additional final command:

```powershell
node node_modules/@playwright/test/cli.js test tests/e2e/imports-ui.spec.ts --project=desktop --project=mobile --output=test-results-quality-import-ui --reporter=list
node node_modules/@playwright/test/cli.js test tests/e2e/quality-layout-ui.spec.ts --project=desktop --grep 'at 320px' --output=test-results-quality-clean-capture --reporter=list
npm run typecheck
npm run lint
npm run format:check
npm test
npm run test:imports
npm audit
npm run build
```

Import UI: **8/8 PASS (1.2m)**, including real queue creation, persisted pause/resume, worker processing, retry/history, genuine original EPUB controls/settings/CFI, metadata-only access denial and actual PDF page restoration on desktop/mobile. Total distinct execution: **32 API + 54 browser**, with 8 intentional duplicate-matrix skips, plus 10 repetitions of the oversized-body case and one clean-capture repeat. No failed final scenario. TypeScript/ESLint/format PASS; 43 unit + 55 import tests PASS; npm audit 0 vulnerabilities; production build/standalone check PASS. Existing source content, users, progress and migration history were not reset. Tests clean their owned fixture users/jobs/files and restore the exact temporarily revoked rights field.

Baseline failures above remain recorded; they are not concealed by final pass counts. Low-priority static findings and external environments remain documented in FINAL_QUALITY_REPORT.md.
