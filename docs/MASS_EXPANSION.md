# Mass catalog expansion

Targets are 50,000 catalog editions and eventually 5,000 authorized readable editions. They are not current availability claims. Run `npm run import:status` against the running database for actual counts.

## Checkpoints

Validate the existing original EPUB/PDF slice first. Then finish the existing 500-record snapshot before advancing through 5,000, 20,000 and 50,000 records. A failed stage must retain its durable job IDs and errors. Resume it rather than rewriting its pinned source manifest. Do not run a watch worker concurrently with import recovery integration tests.

## Source boundaries

- Gutenberg: use the public-domain machine-readable catalog, not HTML scraping. Controlled file requests must follow https://www.gutenberg.org/policy/robot_access.html. A catalog record is not permission to distribute its text worldwide.
- Open Library: monthly dumps are documented at https://openlibrary.org/developers/dumps. Preserve `/books/OL…M` edition IDs separately from work IDs. The documented compressed editions dump is approximately 9.2 GB and authors another 0.5 GB; downloaded and expanded data need a separate disk budget. Do not silently start this download or infer text/cover rights from metadata availability.
- Standard Ebooks: verify exact edition license and approved bulk access before acquisition. No files from this provider are counted merely because the provider is listed in the plan.
- Kazakh references: retain verified original-language bibliographic facts. Unverified edition, translation, cover and recording rights remain metadata-only.

## Verification evidence

Actual delegated specialists in this increment: `/root/backend_scale` (backend ingestion, bounded queries, pause/resume), `/root/frontend_scale` (catalog/admin UI, pagination, sitemap and locale fix), `/root/designer_mass` (read-only UX review), `/root/test_checkpoint` (real database/API/browser validation), and `/root/review_mass` (independent performance/security audit). Both high findings from the initial independent audit were corrected and rechecked.

Record each stage's persisted source count, readable count, metadata-only count, failed items, duplicate count and file bytes. Check unique provider/source IDs, distinct editions, database constraints, server pagination, title/author search, language/availability filters and actual detail routes. Validate file digests and reader opening separately from metadata import success. Preserve user libraries, reading positions and existing records.

At the start of this increment PostgreSQL confirmed six source-linked readable records, EPUB and PDF formats and zero failed import items. This is a baseline, not a stage completion report.

First checkpoint completed: 500 PG records and six Kazakh records, 506 source-linked books, six readable, 500 metadata-only, zero failed import items. Existing books and user data were retained. The Kazakh collection was populated with verified original-language records.

The 5,000-record import also completed: PostgreSQL confirmed 5,006 source-linked books, six readable, 5,000 metadata-only, six Kazakh records and zero failed import items. This statement describes persisted ingestion; stage validation results are maintained separately in `REAL_LIBRARY_TEST_REPORT.md`.

The 20,000-record import completed as well: 20,000 PG source IDs and six verified Kazakh records, 20,006 source-linked books, six readable, 20,000 metadata-only and zero failed import items. See the test report for validation scope at each stage.

The 50,000-record stage completed at `2026-11-14T18:39:08.183Z`: PostgreSQL confirmed 50,000 PG source IDs, six Kazakh source records, 50,006 source-linked books, six readable (five EPUB and one PDF), 50,000 metadata-only and zero failed import items. There are 50,009 published catalog records including three preserved legacy bibliographic cards without imported source records. One educational sample is retained as a draft with its files and user references intact.

Rerunning the identical full stage completed at `2026-11-14T18:41:39.610Z`, reused existing completed checkpoints and retained 50,000 PG source records. No content download was performed for metadata-only records. Readable expansion to 100/1,000/5,000 requires further edition-specific rights clearance and verified original files; none of these targets is claimed achieved.

The continuous worker was started in a controlled terminal session with `npm run import:worker`. A separately queued genuine one-record job `97fbf361-80c9-4a13-b5c5-faebe0d4b885` completed automatically with one duplicate and zero failures, proving that queued admin work advances without a separate manual batch invocation. This adds one completed verification job after the 53 jobs observed by the final test run; catalog counts are unchanged.

## Resume commands

Start the local database and web server in separate terminals with `npm run db:local` and `npm run dev`. Check counts with `npm run import:status`.

For the optimized local server use `npm run build`, then `npm run start:local`. This uses Next standalone, copies static resources and retains the absolute local book-storage path when the server changes its working directory.

After the 500-record validation passes:

```powershell
python scripts/prepare-scale.py --target 5000
node --import tsx scripts/import-stage.ts data/sources/snapshots/parser-v2/66847ed723358333/stage-5000.json
```

Rerun the same stage command after interruption to reuse persisted jobs. A failed or partial job requires fixing the recorded error and targeted retry in the admin manager before continuing. Do not replace a pinned snapshot. After validation of each completed stage, prepare the next with `--target 20000`, then `--target 50000`, and use the printed stage path.

`npm run import:worker` runs the normal continuous worker. Docker has a separate `import-worker` target; supply runtime environment and persistent source mounts. The production worker uses configured S3 storage. For the local Docker development stack, run `docker compose exec app npm run import:worker` in a separate terminal after the app is ready; it shares the development book-storage volume. Docker has not been executed in this environment. No continuous worker should compete with recovery tests.

Pause/resume controls persist `PAUSED` in PostgreSQL. Use the admin dashboard or authenticated `POST /api/admin/imports/:id` with `{"action":"PAUSE"}` / `{"action":"RESUME"}` and the required same-origin/CSRF protections. A paused stage command stops safely; resume the job, then rerun the same stage command. A stopped process can also recover through leases and durable checkpoints. Open Library/Standard Ebooks acquisition, automated refresh scheduling and expanded full-text clearance remain unfinished. The current pipeline does not claim these capabilities.
