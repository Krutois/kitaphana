# Independent review

The reviewer agent performed read-only architecture, security and accessibility review. Implementers fixed findings; the reviewer reread the relevant paths. No application source changes were made by the reviewer.

## Resolved findings

- **High — login/reset race:** password comparison outside a transaction could create a session after reset. Login now locks the User row and rechecks the hash before session creation; reset updates the same row and revokes sessions transactionally. Real concurrent API regression passed.
- **High — unbounded request reads:** checking byte length after `request.text()` could allocate an unbounded chunked body. JSON and multipart now use bounded streaming reads before parsing. Real chunked HTTP tests passed.
- **High — EPUB expansion:** signature-only checking allowed compressed resource exhaustion. Validator checks OCF structure, central-directory bounds/count, entry limits, bounded inflation and actual sizes, and rejects executable/remote content. Unit attack fixtures and real permitted EPUB upload passed.
- **High accessibility — PDF canvas only:** reader now exposes actual PDF text through an accessible current-page transcript. Scans with no text layer have an honest OCR limitation.
- Fixed cover-extension matching, cache policy for unpublished covers, alternative unthrottled email login paths, ADMIN_ONLY file access, PATCH default preservation and overlapping progress saves from one client.
- Frontend fixes cover verification/resend, retryable profile loading, current search state, responsive card visibility, named admin actions and accessible shelf controls.

## Verified boundary checks

Private resources query by session user ID; roles are reevaluated from PostgreSQL. Published availability, file rights and access policies are checked before serving bytes. Reset tokens are hashed, expiring and consumed transactionally. Session cookies are opaque, HttpOnly and SameSite=Lax, with Secure in production. Public response shapes exclude password hashes, tokens and storage keys.

## Dependency and build handling

Security overrides select xmldom 0.8.15 for EPUB.js, patched Nodemailer for custom SMTP, deepmerge-ts 8 for the Prisma CLI configuration, and minimatch 11 for the lint toolchain. These preserve the tested APIs and are locked in `package-lock.json`. The Auth.js Credentials provider is deliberately unused because it requires JWT sessions; password login creates Prisma adapter database sessions directly. Runtime tests verify Auth.js session reads and revocation. Nodemailer API compatibility was checked with an in-memory transport without sending external messages.

Production builds exclude development data from file tracing and remove local dotenv copies from standalone output. Runtime secrets are supplied by the deployment environment. `.env` and private storage are ignored by Git and Docker build context.

## Limits

The final reviewer also identified first-page EPUB bookmark initialization, stale per-card optimistic favorites and untranslated admin genres. These were corrected and reread. Browser QA subsequently confirmed the filter race and unresolved-session action race; both fixes passed browser tests. A 320px hero composition overflow was reproduced with actual element bounds and corrected. The lead retained test failures and focused rerun evidence in `TEST_REPORT.md`.

This audit does not certify the application as universally secure. Actual SMTP delivery, a real production S3 provider, Docker execution, production TLS/proxy configuration and Lighthouse/Web Vitals require their configured environments. Browser and build results are recorded in `TEST_REPORT.md`; do not infer their status from static review alone. Multi-device concurrent writes use last accepted server write; same-client reader saves are serialized. No DRM bypass or OCR is implemented.
