# Architecture

KITAPHANA is a local-first deployable Next.js App Router application on Node.js, with React, strict TypeScript, Tailwind CSS, Radix/shadcn component conventions, Motion and Lucide. Locale-prefixed pages support kk (default), ru and en. PostgreSQL is the only application database, accessed through Prisma 6.19.3; this deliberately selects the mature mutually compatible Prisma 6 migration/client interface instead of mixing major-version configuration contracts.

Public reads and all private mutations share a typed, validated API. Successful resources use `{data}`, lists add pagination, failures use `{error:{code,message,details?}}`. Queries paginate in PostgreSQL and never filter only a browser slice. Ratings use approved reviews; popularity uses stored reading/library records. No invented statistics.

Auth.js (NextAuth v4 stable) uses the Prisma adapter and database sessions. The Credentials provider requires JWT sessions, so password verification is implemented in an independently validated/rate-limited route which creates the same opaque database session. Auth.js reads and manages database sessions. Passwords are hashed and recovery tokens are expiring, hashed and single-use. Every mutation enforces authentication, authorization and origin checks server side.

Books relate to ordered authors, multiple genres, files, reviews, shelves, favorites, progress and bookmarks. Favorites are independent of reading status. Reader positions reference a particular BookFile: EPUB CFI and PDF page are validated separately. User state is isolated by session user ID. Editors manage catalog content; only admins manage privileged roles.

S3-compatible private object storage is required for production book files. Local development may use a private filesystem directory served only through an authorized API. Neither private paths nor object keys appear in public API responses. Content must be public domain, licensed, or original. Development reader samples are original educational documents with explicit licenses; familiar copyrighted books are metadata-only.

Heavy reader engines load only on reader routes. No DRM bypass is supported. Email is provided through SMTP environment configuration; missing email service is documented and does not silently simulate delivery. Docker Compose provides Node and PostgreSQL deployment, with external SMTP/S3 configured by environment.

Deployment is local/Node/Docker as chosen by the user. Sites hosting uses a different Worker runtime and is not used to replace the requested stack.

Local PostgreSQL initializes UTF-8 using the built-in C.UTF-8 provider so Cyrillic/Kazakh case-insensitive search uses Unicode casing across operating systems. See [PostgreSQL locale documentation](https://www.postgresql.org/docs/18/locale.html), [Next.js installation](https://nextjs.org/docs/app/getting-started/installation), [Auth.js Credentials limitation](https://next-auth.js.org/providers/credentials), and [Prisma 6 deployment migrations](https://www.prisma.io/docs/orm/v6/prisma-client/deployment/deploy-database-changes-with-prisma-migrate).
