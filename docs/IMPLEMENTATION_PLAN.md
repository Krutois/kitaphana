# KITAPHANA — implementation checklist

## Active increment: real books and premium reader

See `REAL_LIBRARY_PLAN.md`, `REAL_LIBRARY_UX.md`, `IMPORT_API.md` and `REAL_LIBRARY_TEST_REPORT.md`. This increment extends the verified foundation below with source/edition rights, durable imports, an authenticated real-book slice before scaling to 500 records, a separately verified Kazakh collection and reader improvements. Counts and new test results are reported separately from the original educational sample.

The repository initially contained only agent configuration. The application lives in `kitaphana/`. User requested local startup and Docker deployment instructions. No publication is planned.

## Architecture and ownership

- Lead: dependencies, configuration, architecture, reader, integration, local infrastructure, final verification.
- Designer: `docs/DESIGN_SYSTEM.md`.
- Backend: `prisma/`, `src/lib/` except utils, `src/app/api/`, backend scripts, API documentation.
- Frontend: public/auth/account/admin routes, shared components, translations and styles; excludes API and reader.
- Tester: test files/configuration and `docs/TEST_REPORT.md`.
- Reviewer: independent findings only.

## Phases

- [x] Inspect repository and tools: Node 24.13, npm 11.6, Python 3.13, Git. No Docker/psql on PATH.
- [x] Define isolated ownership and API response contracts.
- [x] Foundation: Next.js App Router, strict TS, Tailwind, Prisma PostgreSQL, migrations.
- [x] Public experience: database-backed multilingual home/catalog/books/authors/collections; representative browser QA passed.
- [x] Accounts implementation: database sessions, registration/recovery, profile, shelves, favorites, reviews; API verification passed.
- [x] Reading: authorized EPUB/PDF, format-specific progress, bookmarks, preferences; API and desktop/mobile engine verification passed.
- [x] Administration implementation: server role checks, content CRUD, storage, moderation, audit logs; real API verification passed.
- [x] Quality: unit/integration/E2E, security review, production build, representative responsive checks; external-service/performance limits documented.
- [x] Document exact tested behavior and remaining limitations.

## Verified results

## Phase verification

1. **Foundation:** created Next/TS/Tailwind/tooling configuration, Prisma schema and SQL migration with constraints and search indexes. Prisma validate/generate passed; migration applied to real PostgreSQL 18.6; seed executed successfully. Windows native PostgreSQL uses an ASCII LocalAppData cache because the project's Cyrillic path is incompatible with the native build.
2. **Public experience:** implemented locale-prefixed public pages, typed translations, SSR locale, theme, navigation, database search/filters/pagination, SEO and supporting pages. Real API search/pagination and GET locale pages passed. No invented reviews or metrics; original licensed CC0 samples and bibliographic-only records are clearly distinguished.
3. **Accounts:** real HTTP tests verify registration/login, opaque Auth.js database sessions, logout, account isolation, persistent shelves/favorites, reviews, role revocation and expiring single-use recovery tokens. Actual SMTP delivery is not configured and remains untested.
4. **Reader:** authorized PDF/EPUB bytes, correct format validation, private/admin-only access, byte ranges, bookmarks and persisted positions passed API tests. Actual EPUB/PDF engines, first-page bookmarks, keyboard pagination, PDF text transcripts and restoration passed desktop/mobile browser tests, including a second-context PDF resume.
5. **Administration:** real test-created admin exercised content CRUD, ordered collections, moderation, valid covers/PDF/EPUB, forged upload rejection, rights revocation and audit entries. Seed does not create known-password accounts. Private local storage passed; production S3 integration remains untested.
6. **Quality:** 43 unit tests and 13 actual HTTP integration tests passed. All 18 distinct browser cases passed across the main run and focused regression reruns. Final TypeScript, full ESLint, formatting and production build passed. Dependency audit reached zero vulnerabilities. Independent reviewer findings and fixes are in `REVIEW.md`. Build output was checked to exclude local dotenv and development storage. Docker and performance targets are documented but not executed/measured here.

## Current runtime and next steps

The user requested the site to remain running locally. PostgreSQL and the Next development server are launched as hidden background processes, with ignored logs in `.local/`; the homepage returned HTTP 200 at `http://127.0.0.1:3000/kk`.

- [x] Evaluated all 18 browser scenarios, inspected desktop/mobile screenshots; all initially failing cases passed focused regression reruns. The report distinguishes full-run and targeted-run counts.
- [x] Fixed session-loading redirects, duplicate favorite state, query/filter races, first-page EPUB state, hydration and 320px hero overflow. Test timing/focus defects were corrected without replacing real browser behavior with mocked APIs.
- [x] Final production build, TypeScript, full ESLint, formatting, 43 unit tests and zero-vulnerability dependency audit passed. Earlier 13 real HTTP integration tests passed.
- [x] Build output excludes local secrets and development data. Final runtime is relaunched locally after the build.
- [x] `TEST_REPORT.md` records SMTP/S3/Docker/manual accessibility/performance and production TLS verification limits.
