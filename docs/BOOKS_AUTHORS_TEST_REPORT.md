# Books, authors and poetry QA

Historical checkpoint: 21 November 2026 (superseded by the 25 November delivery results below). Production-server READY was supplied by the lead. Phase-one source API checks passed 4/4; the direct collection reader passed desktop/mobile after an explicit ready-state wait. An earlier enabled-control/bootstrap race remains reported to the lead and is not silently classified as merely a test defect. Exact-file promotion and the complete UI run are still pending.

## Prepared coverage

- `tests/e2e/poetry-api.spec.ts`: the actual Abai EPUB and all 23 pinned original texts, complete line/stanza fidelity, original titles/order, source SHA, rights, legacy mappings; real import retry idempotency; preservation of a disposable reader's legacy favorite/library/progress/bookmark rows; fail-closed edition/translation/mixed-author validation; specific rejection of a forged single author on a genuine Abai page/revision; unauthorized-file denial.
- `tests/e2e/books-authors-ui.spec.ts`: exact edition cover's source/file/image SHA, original and optimized image delivery, 2:3 containment and broken-image fallback; real author identity and authored works; the actual collection TOC, three original poems and stanza boundaries, visible beginning/ending, real bookmarks and reload; one collection card/search/old-URL mapping; preservation of the old reader and explicit section navigation.

The original versions of individual poems remain available through their existing reader IDs. Tests create and remove only their own local QA account and its private data; import retries use unchanged pinned sources and must not create another standalone poem card or file. Unknown source editions and translations are rejected before content is written.

The section-navigation regression first creates a saved collection CFI, then opens a different poem using the explicit section link, adds a bookmark without turning a page, and reloads. It requires the new section, saved CFI and bookmark CFI to agree and independently confirms that the legacy poem's original CFI remains unchanged. The full-book workflow also waits for the server CFI to equal the stored bookmark before capturing its reopen expectation, avoiding a test-only debounce race.

## Two-phase execution

The poetry shelf is intentionally gated by browser verification of its exact file. First run the source API suite and the direct-ID reader workflow, which writes `.local/poetry-reader-proof-desktop.json` and its mobile counterpart only after all assertions pass. The lead then checks the proof against the current EPUB and promotes that exact file. Only after this promotion can the entire UI suite assert the collection appears in the default reading and poetry shelves.

```powershell
node node_modules/@playwright/test/cli.js test tests/e2e/poetry-api.spec.ts --project=api --output=test-results-poetry-source --reporter=list
node node_modules/@playwright/test/cli.js test tests/e2e/books-authors-ui.spec.ts --project=desktop --project=mobile --grep 'poetry reader preserves' --output=test-results-poetry-reader --reporter=list
# After the lead confirms the exact-file proof:
node node_modules/@playwright/test/cli.js test tests/e2e/books-authors-ui.spec.ts --project=desktop --project=mobile --output=test-results-books-authors --reporter=list
```

Per-file full-prose EPUB/PDF expansion uses the existing `full-books-ui.spec.ts`, maintained and executed by the lead separately. It is not counted here as newly executed coverage.

## Evidence and limits

The tests select the newest authorized collection EPUB, retaining all prior package versions and their historical CFIs. Collection completeness is the defined 23-poem selection; this is not a claim to contain all poems by Abai or a facsimile of a particular printed edition.

Mobile execution is Chromium viewport/touch emulation, not physical Safari. Source text comparison covers all 23 poems; visible browser navigation covers the first, middle and final selected poem. Rendering the original text is distinct from a human editorial review of every line. Counts of source-matched author names are not an independently verified biography for every catalog author.

## Actual phase-one execution — 21 November

```powershell
node node_modules/@playwright/test/cli.js test tests/e2e/poetry-api.spec.ts --project=api --output=test-results-poetry-source-final --reporter=list
node node_modules/@playwright/test/cli.js test tests/e2e/books-authors-ui.spec.ts --project=desktop --project=mobile --grep 'poetry reader preserves' --output=test-results-poetry-reader-final --reporter=list
node node_modules/@playwright/test/cli.js test tests/e2e/books-authors-ui.spec.ts --project=desktop --project=mobile --grep 'poetry reader preserves' --output=test-results-poetry-reader-ready --reporter=list
```

The source API command exited 0: **4/4 PASS, 9.1s**, including all 23 complete original texts/line/stanza boundaries and licenses/history, exact delivered EPUB SHA, legacy mappings, real unchanged import idempotence, preservation of disposable legacy private data, wrong-single-author rejection and unauthorized denial.

The first reader command exited 1: **2/2 FAIL**, 20.3s desktop and 19.3s mobile. After reopening the final poem and choosing the first poem through Contents, the saved CFI remained `epubcfi(/6/46!/4/6[work-source]/4/1:0)`; the failure screenshot also showed the final poem. In the desktop trace, the reopen navigation started at 11906ms, the enabled Contents button was clicked at 13011ms, and the first poem at 13058ms. The Contents DOM attributes had no disabled attribute. Incremental snapshots did not establish whether a loading message was visible at that exact instant. The test had waited for an existing database CFI and a visible title, which can precede the reader completing restoration/reflow. This was reported as a possible product race if enabled controls can accept an intention that restoration then overwrites.

The reader helper was changed to await disappearance of `Loading book…` and an enabled Next button before using Contents. No text, CFI, bookmark or reopen assertion was removed. The targeted repeat exited 0: **2/2 PASS, 38.2s**. Both exact-file proofs were created only after all original-title, first/middle/last poem fidelity, visible beginning/ending, bookmark and reload assertions passed:

- `.local/poetry-reader-proof-desktop.json`
- `.local/poetry-reader-proof-mobile.json`

The full UI suite additionally contains the existing-CFI/deep-section/no-page-turn bookmark regression. It has not yet run. A separate desktop-only visual matrix covers 320/390/1440px and six real page types per width; it should run after final catalog promotion so its PNGs reflect the delivered data, rather than an intermediate shelf. Its mobile duplicate is intentionally skipped and must not be counted as passed.

Static preparation repeated on 21 November: Prettier and scoped ESLint for all three owned E2E files exited 0. A historical global TypeScript check on 19 November found concurrent errors in `scripts/prepare-euclid-reading.ts`; that observation is not a current build verdict. No production files were modified by this QA task. The full UI and final visual matrix remain pending promotion/lead coordination.

## Delivery checks — 25 November 2026

The lead supplied READY for the final production build including reader bootstrap/navigation/reflow fixes. The exact collection had already been promoted after its independent file proof. The final catalog had 58 FULLY_READABLE books (57 prose/nonfiction and one 23-poem collection); this is a database total reported by the lead, not a count of new tests in this file.

Executed commands:

```powershell
node node_modules/@playwright/test/cli.js test tests/e2e/books-authors-ui.spec.ts --project=desktop --project=mobile --grep-invert 'visual matrix' --output=test-results-books-authors-delivery --reporter=list
node node_modules/@playwright/test/cli.js test tests/e2e/books-authors-ui.spec.ts --project=mobile --grep 'an exact edition cover|one poetry collection card' --output=test-results-books-authors-mobile-targeted --reporter=list
```

First command: **8 PASS, 2 FAIL, 1.4 minutes, exit 1**. Desktop passed all five workflows. On mobile the cover and redirected poem-section assertions encountered two matching nodes while Next.js streaming temporarily kept a hidden `S:1` subtree. Both failures were locator strict-mode errors before the content assertions, not evidence of wrong cover bytes or wrong original poetry. Their traces/error-context/screenshots remain in the initial output directory.

Only the affected locators were changed to `:visible`, with explicit `toHaveCount(1)`; exact cover/EPUB hashes, 2:3 geometry, containment, actual failed-image fallback, section title and destination assertions remain. Targeted repeat: **2 PASS, 9.0 seconds, exit 0**. Thus all **10 unique functional cases** have executed successfully across the initial run and the targeted repeat (5 desktop and 5 mobile); this is not reported as a fresh 10/10 single run. Already successful cases were not repeated.

The successful workflows include the real cover and genuine author relation, 23-poem TOC/stanza fidelity and visible first/middle/last navigation, real bookmarks and reload, one collection card/individual-title search/legacy redirect, and the existing-CFI → explicit different poem → bookmark without page turn → reload regression. That regression also independently retained the old individual poem reader's CFI on both viewports.

The initial visual matrix (`test-results-books-authors-visual-delivery`) failed after 14.5 seconds on the same hidden duplicate `#poetry-contents` at 320px. The matrix now requires exactly one visible heading. Its intermediate PNGs are not final-delivery proof. The lead then requested a pause for a small source/rights presentation fix; the final 18-route matrix awaits its new production READY. No earlier failure was discarded.

### Final production image and visual checks

After a production-only packaging fix for Sharp native dependencies and a source/rights presentation change, the lead supplied a new READY. The build also exercised a real WebP transformation from the standalone bundle (build result owned by the lead). QA repeated the two affected cover cases and the visual matrix; the other eight successful functional cases and exact-file book proofs were unchanged.

```powershell
node node_modules/@playwright/test/cli.js test tests/e2e/books-authors-ui.spec.ts --project=desktop --project=mobile --grep 'an exact edition cover' --output=test-results-books-authors-optimizer-final --reporter=list
node node_modules/@playwright/test/cli.js test tests/e2e/books-authors-ui.spec.ts --project=desktop --grep 'visual matrix' --output=test-results-books-authors-visual-final-visible --reporter=list
```

- Cover checks: **2 PASS, 15.7 seconds, exit 0**. Both desktop and mobile now explicitly request the optimized cover URL and require HTTP 200 and an image Content-Type, in addition to byte fidelity, actual image decoding, 2:3 containment and a real intercepted-image failure producing the labelled typographic fallback.
- Visual matrix: **1 PASS, 42.1 seconds, exit 0**. This one scenario performed **18 real route visits**: home, catalog, collection, verified-cover book, author and poetry reader at each of 320/390/1440px. Each visible DOM image was scrolled into view and required to finish decoding with naturalWidth > 0; unique relative Next image optimizer URLs additionally required HTTP 200/image Content-Type. Fonts and reader ready-state were awaited. No pageerror or horizontal overflow was observed.
- Fresh final PNGs: `.local/books-authors-{320,390,1440}-{home,catalog,collection,cover,author,poetry}.png`. They supersede intermediate images and contain the final rights-details presentation.

An intermediate matrix repeat (`test-results-books-authors-visual-final`) failed after 7.5 seconds at a remaining unscoped `.detail-cover img` selector matching the hidden streaming subtree. That selector was likewise restricted to the visible image; its loading assertion remains. Both failed matrix attempts and their trace/error-context files are retained. The final successful matrix is in the distinct output directory shown above.

Final QA status: **all 10 unique desktop/mobile functional cases passed**, with the two cover cases additionally repeated on the final image-runtime build; the separate **18-visit visual matrix passed**. These counts do not turn previous failed attempts into passes or claim a new single 10/10 run. Chromium mobile emulation remains the device-testing limit. No production data was reset and QA changed only test/report files and local evidence.
