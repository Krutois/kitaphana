# Kazakh reading verification

Status: actual import and standalone reader verification completed on 2026-11-15. The new collection contains 24 fully readable independent poems: 23 by Абай Құнанбайұлы and «Кел, балалар, оқылық» by Ыбырай Алтынсарин. These are independent poems, not 24 novels or complete author collections.

Baseline reported by the lead: 50,006 source-linked catalog records, six readable English editions and six Kazakh metadata-only records. The old site was initially unavailable; the lead restarted PostgreSQL and the local standalone site. Verification below was executed after the new import and rebuilt reader were ready.

Planned verification covers source attribution, original cached-file and HTTP-file checksums, complete work text and stanza/paragraph boundaries, actual headings/TOC, Kazakh glyphs, original work type, metadata-only access denial, desktop/mobile rendering, bookmarking, settings, persisted CFI and reload/resume. Independent short poems are reported as poems, never as full-length novels or fabricated chapters.

Source-rights judgments are owned by the source specialist and independent reviewer. An accessible website alone does not establish redistribution rights.

## Actual execution

- Kazakh API: **2/2 PASS**, 6.7 seconds. Every one of the 24 imported EPUBs was retrieved through the authenticated real file endpoint. HTTP bytes, cached EPUB bytes and manifest SHA-256 matched. Each work's entire stanza text was compared with the separately pinned UTF-8 source TXT; source SHA-256, original first/last lines, revision ID and all stanza counts matched. Unapproved Kazakh metadata-only records returned no readable files and reader access was denied with HTTP 403.
- All nine requested Kazakh letters occurred in the actual collected source documents: **Ә, Ғ, Қ, Ң, Ө, Ұ, Ү, Һ, І**. They were not added to any work for testing. The browser also checked font availability for this glyph string.
- Combined standalone browser run: **10/10 PASS**, 1.2 minutes. Six Kazakh cases covered desktop/mobile reading of two distinct works, original title/TOC, source-complete DOM text, serif typography, zero stanza indentation, three themes, page navigation, bookmarks, reload/resume, six actual readable Kazakh homepage cards and seven working language/genre filter links. Four existing English Alice EPUB and Euclid PDF cases passed as regression coverage.
- Additional focused settings checks: **2/2 PASS**, 27.2 seconds. Actual computed font size reached 32px; stanza line height/font size reached 2.4. The mobile case dispatched a real touch swipe into the visible EPUB iframe and required the persisted CFI to change. Bookmark jump and reload restored persisted locations.
- Actual-verse screenshots: **2/2 PASS**, 15.7 seconds. The initial screenshot capture showed only the title plate. A first refinement incorrectly required the first stanza still to be visible after turning a desktop page; it failed because the next page correctly displayed later stanzas. The final check requires an actual source stanza to intersect the reader viewport, then captures it. Both screenshots were viewed: `.local/kazakh-reader-desktop.png` and `.local/kazakh-reader-mobile.png` show authentic verses with clear Kazakh letters, rather than a title-only screen.
- TypeScript, scoped ESLint and Prettier passed during preparation; the lead separately ran the final production build, global lint/typecheck and 43 baseline plus 53 import unit tests.

Manifest tested: `data/sources/snapshots/kazakh-reading/b8d7d1ae3a8b3150dedf58abee8928883e152659e3fc25a3c4ce1d3c7b011a4f.json`. Sources are pinned multilingual Wikisource revisions; derived EPUBs preserve original text and stanza boundaries and contain separate attribution/license material. The API tests compare only the actual literary work with source TXT, excluding license notices from work text.

The lead's final database audit reports 38 Kazakh catalog entries: 24 readable poems and 14 metadata-only entries. This increment created 31 cards (24 readable plus seven metadata-only) and enriched one existing metadata card with a source. No protected novel is represented as readable without permission.

## Limits

Browser execution used Chromium desktop and iPhone-sized Chromium emulation, not physical iOS/Safari. No modern protected full text, complete «Қара сөздер» edition or additional PDF is claimed imported. File/text equality verifies fidelity to the licensed pinned source edition; it is not a critical edition comparison across every historical variant. Rights assessment remains documented separately by the source reviewer.
