# Real books increment

The existing application, accounts, shelves, files and reading state are preserved.

1. Audit: six existing records, five bibliographic-only books, one explicitly marked educational sample, two Kazakh records. The sample is not a real-book import and must not be counted toward the new target.
2. Acquire the official public-domain Gutenberg CSV once; retain its checksum, original fields and source IDs. Prepare 500 distinct factual records. Unknown original publication years remain null; Gutenberg Issued dates are release dates only.
3. Independently review original files for a small set of nineteenth-century English works and an original mathematical PDF. Preserve the package/license bytes, checksums, real paragraphs, navigation and language. A failed download never produces readable availability.
4. Add sources, edition rights and durable jobs/items through additive PostgreSQL migrations. Import and test the approved-content slice first: chapters, PDF pages, TOC, positions, bookmarks and settings.
5. Once the slice passes, process bounded metadata batches toward 500, retry/resume and repeat import to prove idempotence. Evaluate every imported details route and actual database counts.
6. Add a separately verified Kazakh metadata collection. Availability on an external website is not redistribution permission; unverified modern editions remain metadata-only, including repressed authors with potentially different protection terms.
7. Integrate provenance/rights, dynamic language filters, admin imports and premium reader enhancements. Run security/data review, tests, production build and relaunch locally.

Ownership: backend owns Prisma, importer/worker/API/gates; frontend owns catalog/detail/admin UI and translations; lead owns acquisition/source manifests, reader, integration and this plan; tester owns import tests/report; designer delivered REAL_LIBRARY_UX.md; reviewer audits independently without editing.

Source policies: [Gutenberg robots](https://www.gutenberg.org/policy/robot_access.html), [offline catalogs](https://www.gutenberg.org/ebooks/offline_catalogs.html), [license](https://www.gutenberg.org/policy/license.html), [KZ copyright reference](https://www.wipo.int/wipolex/ru/legislation/details/19294). The source's US copyright statement is not treated as a worldwide permission. Full-text decisions are per reviewed edition; factual catalog metadata and full-text rights are separate.

Final counts and executed checks are recorded in REAL_LIBRARY_TEST_REPORT.md and an acquisition report, not inferred from the requested target.
