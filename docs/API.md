# KITAPHANA API

Все API same-origin. JSON success `{data: value}`; lists public books `{data: Book[], pagination:{page,pageSize,total,totalPages}}`. Failure `{error:{code,message,details?}}`. Mutations require an Origin header equal to NEXTAUTH_URL and JSON Content-Type, except multipart uploads. Cookies are HttpOnly database sessions. Codes: 400 validation, 401 authentication, 403 role/origin/rights, 404 absent resource, 409 conflict, 429 limit, 503 unconfigured delivery/storage.

## Public / SSR

`GET /api/books?q=&genre=slug&language=kk&availability=AVAILABLE|METADATA_ONLY&year=2020&sort=newest|title|popular|rating&page=1&pageSize=12`.

Book: `{id,slug,title,description,isbn,publicationYear,publisher,languageCode,coverUrl,pageCount,visibility,readingAvailability,sampleContent,createdAt,updatedAt,authors:[{id,slug,name,biography,portraitUrl}],genres:[{id,slug,name,nameRu,nameEn,description}],files:[{id,format,mimeType,fileSize}],rating:number|null,reviewCount,popularity}`. No artificial ratings. Popularity = library additions + favorites; popular sort uses library additions.

`GET /api/books/:slug`; `GET /api/books/:slug/reviews` approved reviews with `{id,rating,content,createdAt,user:{name,image}}` only.

`GET /api/authors`, `/api/authors/:slug` (author with `books:Book[]`), `/api/genres`, `/api/collections`, `/api/collections/:slug` (collection with `books:Book[],bookCount`).

SSR imports from `@/lib/catalog`: `getBooks(query?:CatalogQuery)` returns paginated envelope; `getBookBySlug(slug)`, `getBookById(id)` return Book|null; `getAuthors()`, `getGenres()`, `getCollections()` return arrays; `getAuthorBySlug(slug)`, `getCollectionBySlug(slug)` nullable detail. Dates are Date server-side, ISO strings in JSON.

## Authentication

POST `/api/auth/register` `{name,email,password}` (password 12–72 UTF-8 bytes), `/api/auth/login` `{email,password}`, `/api/auth/logout` `{}`, `/api/auth/forgot-password` `{email}`, `/api/auth/reset-password` `{token,password}`, `/api/auth/verify-email` `{token}`. Register/login return `{data:{user:{id,name,email,role,preferredLocale,theme,image}}}`; register does not sign in. Generic forgot response; 503 if SMTP unavailable. Verification is required when SMTP configured. Auth.js `/api/auth/session` works with the same DB session.

## Personal

GET `/api/me` → `{data:{user:{id,name,email,role,preferredLocale,theme,image,readingGoal,emailVerified,createdAt},statistics:{completed,reading,favorites},history:[{id,bookId,...progress,book:Book}]}}`.
PATCH `/api/me` `{name?,image?:HTTPS URL|null,preferredLocale?:kk|ru|en,theme?:dark|light|system,readingGoal?:number}`.

GET `/api/library?status=WANT_TO_READ|READING|COMPLETED` → `{data:[{id,userId,bookId,status,addedAt,startedAt,finishedAt,updatedAt,book:Book,progress:Progress|null}]}`. PUT `/api/library/:bookId` `{status}`; DELETE same.

GET `/api/favorites` → `{data:[{bookId,createdAt,book:Book}]}`. PUT `/api/favorites/:bookId` `{}`; DELETE same.

GET `/api/reader/:bookId` → `{data:{book:Book,files:Book.files,progress:Progress|null,bookmarks:Bookmark[]}}`; private bytes GET `/api/files/:fileId` requires session, published AVAILABLE book, AUTHORIZED rights, and matching accessPolicy; supports HTTP Range for PDF. Source storage paths never exposed.

GET `/api/progress/:bookId` → `{data:Progress|null}`; PUT `{bookFileId,locationType:EPUB_CFI|PDF_PAGE,epubCfi?:string,pdfPage?:number,pdfPageOffset?:number,progressPercent:number}`. Exactly matching format positions required.

GET/POST `/api/bookmarks/:bookId` (POST `{bookFileId,epubCfi?:string,pdfPage?:number,label:string}`); DELETE `/api/bookmarks/:bookId/:id`.

GET `/api/reviews/:bookId` returns the current user's review or null, including pending moderation. PUT same `{rating:1..5,content:string}` creates or updates a pending review; DELETE same removes the current user's review. Approved ratings only; own edited review returns to moderation.

## Administration

EDITOR/ADMIN: GET `/api/admin/metrics` → `{data:{books,users,reviews,pendingReviews,files}}`; GET `/api/admin/books|authors|genres|collections|reviews|uploads|audit` → `{data:[]}` (books use full Book shape plus authorIds and genreIds). All lists bounded to 200 except audit 100. POST `/api/admin/books|authors|genres|collections`; PATCH/DELETE `/api/admin/:resource/:id`. Book DELETE archives. Foreign IDs validated by DB constraints.

Book payload `{slug,title,description,isbn?,publicationYear?,publisher?,languageCode,coverUrl?,pageCount?,visibility,readingAvailability,authorIds:string[],genreIds:string[]}`; Author `{slug,name,biography,portraitUrl?}`; Genre `{slug,name,nameRu?,nameEn?,description?}`; Collection `{slug,title,description,coverUrl?,published,bookIds:string[]}` (array order retained).

PATCH `/api/admin/reviews/:id` `{status:APPROVED|REJECTED|PENDING}`. DELETE removes review. Multipart POST `/api/admin/uploads` fields `bookId`, `file`, `rightsStatus:AUTHORIZED`, `accessPolicy:AUTHENTICATED|ADMIN_ONLY`, `license` (rights statement). PDF/EPUB maximum 25 MiB; image covers maximum 5 MiB. For cover upload use `kind=cover`, and file JPEG/PNG/WebP; successful response `{data:{id?,url?,...}}`. Upload failures audit-logged. DELETE `/api/admin/uploads/:id` revokes reading rights (keeps original storage blob/audit).

ADMIN only: GET `/api/admin/users` safe fields; PATCH `/api/admin/users/:id` `{role:USER|EDITOR|ADMIN}`; self role changes forbidden; session state reevaluates DB role per request. Audit entries record actor/action/entity/id, never passwords/tokens.
