# KITAPHANA verification report

Status: final production build, unit and real HTTP integration checks passed. All 18 desktop/mobile browser scenarios have been evaluated successfully across the full run and focused regression reruns described below.

## Final verification by the lead

- `npm test`: **43 tests passed in 4 files**, exit 0, 9.35 seconds. The non-failing Vite future-config warning remains.
- `npm run lint`: full-project ESLint **exit 0** after final source corrections.
- `npm run format:check`: all matched files follow Prettier formatting, **exit 0**.
- `npm audit --json`: **0 vulnerabilities** (including development dependencies).
- `npm run build`: **exit 0**, optimized compilation and TypeScript checks passed, no build warnings. The post-build check confirmed standalone contains no local dotenv files, private development storage or local database cache.
- Full browser run using matching Chromium 158: **15 passed, 3 failed**, 3.3 minutes. Registration/login, duplicate-card favorite reconciliation, personal shelves/profile, real desktop admin form create/edit/archive, mobile admin navigation, PDF canvas/transcript/resume, all public locales, filters and anonymous route protection passed. One actual 320px hero overflow and two EPUB test timing/focus defects were then corrected.
- Focused `--grep 'EPUB|320px'` rerun: **both 320px viewport checks passed**. Hero covers now fit the viewport through a narrower composition. The first EPUB correction exposed that `body.press()` did not move focus from the bookmarks toolbar into its non-focusable iframe body.
- Final `--grep EPUB` rerun: **2 passed**, exit 0, **29.7 seconds**. The test now clicks actual chapter text before using the keyboard and waits for the changed CFI after the 1.2-second debounced save. It verifies first-page progress and bookmark, ArrowRight, another bookmark, reload and restoration on desktop and mobile. Production keyboard handling was not bypassed or replaced by API calls.

These results cover all **18 distinct browser cases**; they are not represented as a single 18/18 command result. Earlier failed attempts are retained below as historical results. Final screenshots at `docs/screenshots/home-desktop.png` (1440px) and `home-mobile.png` (390px) were captured by passing public-page tests and inspected by the lead. The subsequent CSS adjustment applies only below 360px.

## Earlier verification history

The following notes record the state at each earlier attempt; pending items in these historical notes have been superseded by the final verification above.

- Stable matching Chromium **158.0.8127.18** launch verified. `node node_modules/@playwright/test/cli.js test --project=desktop --project=mobile` — **11 passed, 3 failed**, duration **3.8 minutes**. Real EPUB/PDF rendering, CFI/page restoration, bookmarks, text transcript, multilingual public pages, catalog details/empty states and anonymous protection passed on desktop and mobile. Desktop search+genre race lost genre during pending navigation (application defect). Mobile fast favorite action treated the unresolved session as anonymous and redirected to login (application defect). Desktop account redirect assertion used 10 seconds while the protected route cold compilation took 17.4 seconds (test timing defect; assertion corrected to 30 seconds).
- Added regression coverage for bookmarking the initial EPUB page before turning, explicit 320px overflow checks and public hydration errors. Final screenshot targets are desktop 1440px and mobile 390px. Test/config formatting completed with Prettier.

- `node node_modules/vitest/vitest.mjs run` — **4 files passed, 43 tests passed**, duration 5.28 seconds. Covers real security/validation/storage/EPUB validation modules; filesystem and database access are mocked only in isolated unit tests. Vite emitted a non-failing warning about future native config loading of ESM syntax in `vitest.config.ts`.
- Final unit repeat after dependency overrides — **4 files passed, 43 tests passed**, duration **2.89 seconds**.
- `node node_modules/@playwright/test/cli.js test --project=api` — **13 passed**, 57.3 seconds, against real PostgreSQL 18.6, applied migrations, seeded authorized CC0 EPUB/PDF and the running Next.js development server at `http://127.0.0.1:3000`. Includes admin CRUD/moderation, all upload formats, forged/executable upload rejection, chunked body limits, private/admin-only file access, partial PATCH preservation, authentication, ownership, rate limit and recovery race regressions.
- First browser attempt (`--project=desktop --project=mobile`) — **12 launch failures**, no application interaction occurred. Exact cause: `browserType.launch: Executable doesn't exist at C:\\Users\\sdads\\AppData\\Local\\ms-playwright\\chromium_headless_shell-1254\\chrome-headless-shell-win64\\chrome-headless-shell.exe`. Previously installed Chromium1223 does not match the current Playwright package. Required browser installation is in progress; no browser pass is claimed.
- Browser fallback uses supported `PLAYWRIGHT_CHANNEL=msedge`; actual `browser.version()` **157.0.4341.46**. The first account test exposed a QA selector mismatch: registration's accessible password label includes its help text. Test corrected to match `/^Password/`. Reader attempts coincided with a confirmed development full-reload storm (approximately 1000 HTTP events and repeated cancelled API requests); the lead confirmed concurrent production build/config changes. This suite was stopped, and reader results require a stable-server rerun. These attempts do not establish a reader functionality failure or a pass.

## Automated checks

- `npm test`: deterministic origin/CSRF, token hashing, trusted-proxy identity, private storage path boundaries, production storage selection, strict account payloads, bcrypt byte limits, reader location formats and safe cover URL validation.
- `npm run test:e2e -- --project=api`: actual HTTP integration against the configured PostgreSQL-backed app. Covers search/pagination, registration, database sessions, logout, private routes/files, cross-user isolation, shelves/favorites, pending ratings, format-specific progress, bookmarks, persistent rate limits, admin CRUD/moderation, valid and forged uploads, file ranges/revocation, role revocation, reset-token expiry/concurrent single-use/session invalidation and verification-token purpose. Creates unique disposable QA user records; requires development seed containing an authorized PDF sample and SMTP verification disabled locally.
- `npm run test:e2e -- --project=desktop --project=mobile`: multilingual public navigation, catalog/details/empty states, anonymous account guards and horizontal overflow; real EPUB chapter rendering, saved CFI/bookmark/reload; real PDF.js canvas and page restoration in a second browser context.

`TEST_BASE_URL` defaults to `http://127.0.0.1:3000`. Mutation Origin must match `NEXTAUTH_URL`. Tests use a running server; they do not start infrastructure or fabricate API responses. Browser tests require Playwright Chromium installed.

Admin, recovery and reader fixtures create random users directly in the local development PostgreSQL database, then sign in through the real API. They clean up owned content/users in `finally`. Fixture writes to a non-loopback database are refused unless `QA_ALLOW_DB_FIXTURES=true`. Recovery tests insert hashed test tokens to exercise the real reset/verification endpoints; SMTP delivery itself is not simulated or claimed as tested.

## Pending verification

Real SMTP delivery, production S3 integration, measured Lighthouse/Web Vitals/accessibility targets, screen-reader manual testing, Docker startup and production TLS/proxy configuration remain unverified. Docker and external-service configuration are documented, not claimed as executed. Scanned PDFs without a text layer require external OCR; DRM-protected content is unsupported.
