import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { hash, compare } from "bcryptjs";
import { fileTypeFromBuffer } from "file-type";
import { db } from "./db";
import {
  requireUser,
  requireEditor,
  requireAdmin,
  sessionCookieName,
  sessionCookieOptions,
} from "./auth";
import {
  ApiError,
  checkOrigin,
  hashToken,
  rateLimit,
  requestIdentity,
} from "./security";
import { mailConfigured, sendActionEmail } from "./mail";
import {
  retrieveFile,
  storeFile,
  storedFileSize,
  retrieveFileRange,
} from "./storage";
import {
  getBooks,
  getBookBySlug,
  getBookById,
  getAuthors,
  getAuthorBySlug,
  getGenres,
  getCollections,
  getCollectionBySlug,
  bookInclude,
  serializeBook,
} from "./catalog";
import {
  registerSchema,
  loginSchema,
  accountEmail,
  password,
  profileSchema,
  bookSchema,
  authorSchema,
  genreSchema,
  collectionSchema,
  progressSchema,
  bookmarkSchema,
  uuid,
} from "./validation";
import { validateEpub } from "./epub-validation";
import { pdfPageCount, validatePdf } from "./pdf-validation";

const ok = (data: unknown, status = 200) =>
  NextResponse.json(
    { data },
    { status, headers: { "Cache-Control": "no-store" } },
  );
const safeUser = (u: {
  id: string;
  name: string | null;
  email: string;
  role: string;
  preferredLocale: string;
  theme: string;
  image: string | null;
  readingGoal: number;
  emailVerified: Date | null;
  createdAt: Date;
}) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  preferredLocale: u.preferredLocale,
  theme: u.theme,
  image: u.image,
  readingGoal: u.readingGoal,
  emailVerified: u.emailVerified,
  createdAt: u.createdAt,
});
function suppliedFields<T extends object>(parsed: T, raw: unknown): T {
  return Object.fromEntries(
    Object.entries(parsed).filter(
      ([key]) =>
        raw !== null && typeof raw === "object" && Object.hasOwn(raw, key),
    ),
  ) as T;
}
async function boundedBody(request: Request, limit: number) {
  if (Number(request.headers.get("content-length") ?? 0) > limit)
    throw new ApiError(413, "BODY_TOO_LARGE", "Request exceeds limit.");
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let length = 0;
  let deferredRelease = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        chunks.length = 0;
        // Discard a bounded tail after responding. Cancelling immediately can
        // reset a chunked upload while the client is still writing its trailer.
        after(async () => {
          const deadline = setTimeout(
            () => void reader.cancel().catch(() => {}),
            2000,
          );
          try {
            let discarded = 0;
            while (discarded < 1_000_000) {
              const tail = await reader.read();
              if (tail.done) return;
              discarded += tail.value.byteLength;
            }
            await reader.cancel();
          } catch {
            /* The peer may already be gone. */
          } finally {
            clearTimeout(deadline);
            reader.releaseLock();
          }
        });
        deferredRelease = true;
        throw new ApiError(413, "BODY_TOO_LARGE", "Request exceeds limit.");
      }
      chunks.push(value);
    }
  } finally {
    if (!deferredRelease) reader.releaseLock();
  }
  return Buffer.concat(chunks, length);
}
async function json(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json"))
    throw new ApiError(415, "CONTENT_TYPE", "JSON body required.");
  const raw = (await boundedBody(request, 100000)).toString("utf8");
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Invalid JSON.");
  }
}
async function audit(
  actorId: string,
  action: string,
  entity: string,
  entityId?: string,
  metadata?: Prisma.InputJsonValue,
) {
  await db.auditLog.create({
    data: { actorId, action, entity, entityId, metadata },
  });
}
async function publicBook(id: string) {
  uuid.parse(id);
  const book = await getBookById(id);
  if (!book) throw new ApiError(404, "NOT_FOUND", "Book not found.");
  return book;
}
async function accessibleFile(
  id: string,
  user: Awaited<ReturnType<typeof requireUser>>,
) {
  uuid.parse(id);
  const file = await db.bookFile.findUnique({
    where: { id },
    include: { book: true, rights: true },
  });
  if (!file) throw new ApiError(404, "NOT_FOUND", "File not found.");
  if (
    file.rightsStatus !== "AUTHORIZED" ||
    (file.rights !== null && file.rights.status !== "AUTHORIZED") ||
    file.book.visibility !== "PUBLISHED" ||
    file.book.readingAvailability !== "AVAILABLE" ||
    (file.accessPolicy === "ADMIN_ONLY" && user.role !== "ADMIN")
  )
    throw new ApiError(
      403,
      "READING_UNAVAILABLE",
      "Reading rights unavailable.",
    );
  return file;
}
async function personal(request: Request, parts: string[], url: URL) {
  const user = await requireUser();
  const [resource, id, subId] = parts;
  const method = request.method;
  if (method !== "GET") await rateLimit(`user:${user.id}`, 180, 60);
  if (resource === "me") {
    if (method === "PATCH")
      return ok(
        safeUser(
          await db.user.update({
            where: { id: user.id },
            data: profileSchema.parse(await json(request)),
          }),
        ),
      );
    if (method !== "GET")
      throw new ApiError(405, "METHOD_NOT_ALLOWED", "Method not allowed.");
    const [completed, reading, favorites, history] = await Promise.all([
      db.libraryEntry.count({
        where: { userId: user.id, status: "COMPLETED" },
      }),
      db.libraryEntry.count({ where: { userId: user.id, status: "READING" } }),
      db.favorite.count({ where: { userId: user.id } }),
      db.readingProgress.findMany({
        where: { userId: user.id, book: { visibility: "PUBLISHED" } },
        orderBy: { lastReadAt: "desc" },
        take: 20,
        include: { book: { include: bookInclude } },
      }),
    ]);
    return ok({
      user: safeUser(user),
      statistics: { completed, reading, favorites },
      history: history.map((p) => ({ ...p, book: serializeBook(p.book) })),
    });
  }
  if (resource === "library") {
    if (method === "GET") {
      const status = z
        .enum(["WANT_TO_READ", "READING", "COMPLETED"])
        .optional()
        .parse(url.searchParams.get("status") ?? undefined);
      const [entries, progress] = await Promise.all([
        db.libraryEntry.findMany({
          where: { userId: user.id, status, book: { visibility: "PUBLISHED" } },
          orderBy: { updatedAt: "desc" },
          take: 500,
          include: { book: { include: bookInclude } },
        }),
        db.readingProgress.findMany({ where: { userId: user.id } }),
      ]);
      return ok(
        entries.map((e) => ({
          ...e,
          book: serializeBook(e.book),
          progress: progress.find((p) => p.bookId === e.bookId) ?? null,
        })),
      );
    }
    await publicBook(id);
    if (method === "PUT") {
      const { status } = z
        .object({ status: z.enum(["WANT_TO_READ", "READING", "COMPLETED"]) })
        .strict()
        .parse(await json(request));
      const times = {
        startedAt: status === "READING" ? new Date() : undefined,
        finishedAt: status === "COMPLETED" ? new Date() : null,
      };
      return ok(
        await db.libraryEntry.upsert({
          where: { userId_bookId: { userId: user.id, bookId: id } },
          create: { userId: user.id, bookId: id, status, ...times },
          update: { status, ...times },
        }),
      );
    }
    if (method === "DELETE") {
      await db.libraryEntry.deleteMany({
        where: { userId: user.id, bookId: id },
      });
      return ok({ deleted: true });
    }
  }
  if (resource === "favorites") {
    if (method === "GET")
      return ok(
        (
          await db.favorite.findMany({
            where: { userId: user.id, book: { visibility: "PUBLISHED" } },
            orderBy: { createdAt: "desc" },
            take: 500,
            include: { book: { include: bookInclude } },
          })
        ).map((f) => ({ ...f, book: serializeBook(f.book) })),
      );
    await publicBook(id);
    if (method === "PUT")
      return ok(
        await db.favorite.upsert({
          where: { userId_bookId: { userId: user.id, bookId: id } },
          create: { userId: user.id, bookId: id },
          update: {},
        }),
      );
    if (method === "DELETE") {
      await db.favorite.deleteMany({ where: { userId: user.id, bookId: id } });
      return ok({ deleted: true });
    }
  }
  if (resource === "progress") {
    await publicBook(id);
    if (method === "GET")
      return ok(
        await db.readingProgress.findUnique({
          where: { userId_bookId: { userId: user.id, bookId: id } },
        }),
      );
    if (method === "PUT") {
      const data = progressSchema.parse(await json(request));
      if (data.expectedUserId && data.expectedUserId !== user.id)
        throw new ApiError(
          409,
          "SESSION_CHANGED",
          "The signed-in account changed. Sign in again before saving this draft.",
        );
      const file = await accessibleFile(data.bookFileId, user);
      if (
        file.bookId !== id ||
        (data.locationType === "EPUB_CFI") !== (file.format === "EPUB")
      )
        throw new ApiError(
          400,
          "INVALID_POSITION",
          "Position must match the book file format.",
        );
      if (
        data.locationType === "PDF_PAGE" &&
        data.pdfPage > (await pdfPageCount(file))
      )
        throw new ApiError(
          400,
          "INVALID_POSITION",
          "Page exceeds book length.",
        );
      const {
        expectedUpdatedAt,
        expectedUserId: _expectedUserId,
        ...position
      } = data;
      void _expectedUserId;
      const values = {
        ...position,
        epubCfi: data.locationType === "EPUB_CFI" ? data.epubCfi : null,
        pdfPage: data.locationType === "PDF_PAGE" ? data.pdfPage : null,
        pdfPageOffset:
          data.locationType === "PDF_PAGE" ? data.pdfPageOffset : null,
        lastReadAt: new Date(),
      };
      const result = await db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.id}), hashtext(${id}))`;
        const existing = await tx.readingProgress.findUnique({
          where: { userId_bookId: { userId: user.id, bookId: id } },
        });
        if (
          (expectedUpdatedAt ? new Date(expectedUpdatedAt).getTime() : null) !==
          (existing?.updatedAt.getTime() ?? null)
        )
          return { conflict: true as const, current: existing };
        const updatedAt = new Date(
          Math.max(Date.now(), (existing?.updatedAt.getTime() ?? 0) + 1),
        );
        const saved = await tx.readingProgress.upsert({
          where: { userId_bookId: { userId: user.id, bookId: id } },
          create: { ...values, updatedAt, userId: user.id, bookId: id },
          update: { ...values, updatedAt },
        });
        await tx.libraryEntry.upsert({
          where: { userId_bookId: { userId: user.id, bookId: id } },
          create: {
            userId: user.id,
            bookId: id,
            status: "READING",
            startedAt: new Date(),
          },
          update: {},
        });
        return { conflict: false as const, current: saved };
      });
      if (result.conflict)
        return NextResponse.json(
          {
            error: {
              code: "PROGRESS_CONFLICT",
              message: "A newer position was saved on another device.",
            },
            data: { current: result.current },
          },
          { status: 409, headers: { "Cache-Control": "no-store" } },
        );
      return ok(result.current);
    }
  }
  if (resource === "bookmarks") {
    await publicBook(id);
    if (method === "GET")
      return ok(
        await db.bookmark.findMany({
          where: { userId: user.id, bookId: id },
          orderBy: { createdAt: "desc" },
          take: 500,
        }),
      );
    if (method === "POST") {
      const data = bookmarkSchema.parse(await json(request));
      const { expectedUserId, ...bookmark } = data;
      if (expectedUserId && expectedUserId !== user.id)
        throw new ApiError(
          409,
          "SESSION_CHANGED",
          "The signed-in account changed. Sign in again before saving this bookmark.",
        );
      const file = await accessibleFile(data.bookFileId, user);
      if (
        file.bookId !== id ||
        Boolean(data.epubCfi) !== (file.format === "EPUB")
      )
        throw new ApiError(
          400,
          "INVALID_POSITION",
          "Bookmark format mismatch.",
        );
      if (data.pdfPage && data.pdfPage > (await pdfPageCount(file)))
        throw new ApiError(
          400,
          "INVALID_POSITION",
          "Page exceeds the selected PDF length.",
        );
      return ok(
        await db.bookmark.create({
          data: { ...bookmark, userId: user.id, bookId: id },
        }),
        201,
      );
    }
    if (method === "DELETE") {
      uuid.parse(subId);
      await db.bookmark.deleteMany({
        where: { id: subId, userId: user.id, bookId: id },
      });
      return ok({ deleted: true });
    }
  }
  if (resource === "reviews") {
    await publicBook(id);
    if (method === "GET")
      return ok(
        await db.review.findUnique({
          where: { userId_bookId: { userId: user.id, bookId: id } },
        }),
      );
    if (method === "PUT") {
      await rateLimit(`reviews:${user.id}`, 20, 3600);
      const data = z
        .object({
          rating: z.number().int().min(1).max(5),
          content: z.string().trim().min(10).max(5000),
        })
        .strict()
        .parse(await json(request));
      return ok(
        await db.review.upsert({
          where: { userId_bookId: { userId: user.id, bookId: id } },
          create: { ...data, userId: user.id, bookId: id },
          update: { ...data, status: "PENDING" },
        }),
      );
    }
    if (method === "DELETE") {
      await db.review.deleteMany({ where: { userId: user.id, bookId: id } });
      return ok({ deleted: true });
    }
  }
  if (resource === "reader" && method === "GET") {
    const book = await publicBook(id);
    const files = await db.bookFile.findMany({
      where: {
        bookId: id,
        rightsStatus: "AUTHORIZED",
        OR: [
          { rights: { is: null } },
          { rights: { is: { status: "AUTHORIZED" } } },
        ],
        ...(user.role === "ADMIN" ? {} : { accessPolicy: "AUTHENTICATED" }),
      },
      select: { id: true, format: true, mimeType: true, fileSize: true },
      orderBy: { uploadedAt: "desc" },
    });
    const declared = await db.book.findUnique({
      where: { id },
      select: { readingAvailability: true },
    });
    if (declared?.readingAvailability !== "AVAILABLE" || !files.length)
      throw new ApiError(
        403,
        "READING_UNAVAILABLE",
        "This book is metadata only.",
      );
    const [progress, bookmarks] = await Promise.all([
      db.readingProgress.findUnique({
        where: { userId_bookId: { userId: user.id, bookId: id } },
      }),
      db.bookmark.findMany({
        where: { userId: user.id, bookId: id },
        orderBy: { createdAt: "desc" },
      }),
    ]);
    return ok({
      book: { ...book, readingAvailability: "AVAILABLE", files },
      userId: user.id,
      files,
      progress,
      bookmarks,
    });
  }
  if (resource === "files" && ["GET", "HEAD"].includes(method)) {
    const file = await accessibleFile(id, user);
    const size = await storedFileSize(file.storageKey);
    let start = 0,
      end = size - 1,
      status = 200;
    const range = request.headers.get("range");
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match)
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${size}` },
        });
      start = match[1]
        ? Number(match[1])
        : Math.max(0, size - Number(match[2]));
      end = match[1] && match[2] ? Math.min(Number(match[2]), end) : end;
      if (
        (!match[1] && !Number(match[2])) ||
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start > end ||
        start >= size
      )
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${size}` },
        });
      status = 206;
    }
    const body =
      method === "HEAD"
        ? null
        : new Uint8Array(
            status === 206
              ? await retrieveFileRange(file.storageKey, start, end)
              : await retrieveFile(file.storageKey),
          );
    return new Response(body, {
      status,
      headers: {
        "Content-Type": file.mimeType,
        "Content-Length": String(end - start + 1),
        "Content-Disposition": `inline; filename="book.${file.format.toLowerCase()}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Accept-Ranges": "bytes",
        ...(status === 206
          ? { "Content-Range": `bytes ${start}-${end}/${size}` }
          : {}),
      },
    });
  }
  throw new ApiError(405, "METHOD_NOT_ALLOWED", "Method not allowed.");
}
function parseAccountInput<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  const field = result.error.issues[0]?.path[0];
  if (field === "email")
    throw new ApiError(400, "INVALID_EMAIL", "Enter a valid email address.");
  if (field === "password")
    throw new ApiError(
      400,
      "INVALID_PASSWORD",
      "Check the password requirements.",
    );
  if (field === "name")
    throw new ApiError(400, "INVALID_NAME", "Enter a display name.");
  if (field === "token")
    throw new ApiError(400, "INVALID_TOKEN", "Invalid or expired token.");
  throw result.error;
}
async function findAccount(email: string) {
  const exact = await db.user.findUnique({ where: { email } });
  if (exact) return exact;
  const matches = await db.user.findMany({
    where: { email: { equals: email, mode: "insensitive" } },
    take: 2,
  });
  return matches.length === 1 ? matches[0] : null;
}
function registrationUnavailable() {
  return new ApiError(
    409,
    "REGISTRATION_UNAVAILABLE",
    "Unable to register this email.",
  );
}
async function authentication(request: Request, action: string) {
  if (request.method !== "POST")
    throw new ApiError(405, "METHOD_NOT_ALLOWED", "POST required.");
  if (action === "logout") {
    const token = request.headers
      .get("cookie")
      ?.split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(`${sessionCookieName}=`))
      ?.slice(sessionCookieName.length + 1);
    if (token && /^[a-f0-9]{64}$/.test(token))
      await db.session.deleteMany({
        where: { sessionToken: token },
      });
    const response = ok({ signedOut: true });
    response.cookies.set(sessionCookieName, "", {
      ...sessionCookieOptions,
      maxAge: 0,
    });
    return response;
  }
  const identity = requestIdentity(request);
  await rateLimit(
    `auth:${action}:${identity}`,
    identity === "shared" ? 1000 : action === "login" ? 40 : 20,
    900,
  );
  const body = await json(request);
  if (action === "register") {
    const data = parseAccountInput(registerSchema, body);
    await rateLimit(`register:${data.email}`, 3, 3600);
    if (
      await db.user.findFirst({
        where: { email: { equals: data.email, mode: "insensitive" } },
        select: { id: true },
      })
    )
      throw registrationUnavailable();
    const passwordHash = await hash(data.password, 12);
    const token = mailConfigured() ? randomBytes(32).toString("hex") : null;
    const user = await db.user
      .create({
        data: {
          name: data.name,
          email: data.email,
          passwordHash,
          tokens: token
            ? {
                create: {
                  tokenHash: hashToken(token),
                  purpose: "verify",
                  expiresAt: new Date(Date.now() + 3600000),
                },
              }
            : undefined,
        },
      })
      .catch((error: unknown) => {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        )
          throw registrationUnavailable();
        throw error;
      });
    let verificationDelivery: "sent" | "failed" | undefined;
    if (token) {
      try {
        await sendActionEmail(user.email, "verify", token);
        verificationDelivery = "sent";
      } catch {
        verificationDelivery = "failed";
      }
    }
    return ok(
      {
        user: safeUser(user),
        verificationRequired: Boolean(token),
        verificationDelivery,
      },
      201,
    );
  }
  if (action === "login") {
    const data = parseAccountInput(loginSchema, body);
    await rateLimit(`login:${data.email}`, 10, 900);
    const user = await findAccount(data.email);
    const valid = await compare(
      data.password,
      user?.passwordHash ??
        "$2b$12$LsE6bDYXqCLWxPEd2O17uOwDNbDuQzFnduYO4Fh0A3s9e6KrdqYhK",
    );
    if (!user || !valid)
      throw new ApiError(
        401,
        "INVALID_CREDENTIALS",
        "Incorrect email or password.",
      );
    if (mailConfigured() && !user.emailVerified)
      throw new ApiError(
        403,
        "EMAIL_UNVERIFIED",
        "Verify your email before signing in.",
      );
    const sessionToken = randomBytes(32).toString("hex");
    const expires = new Date(Date.now() + 30 * 86400000);
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${user.id}::uuid FOR UPDATE`;
      const fresh = await tx.user.findUnique({
        where: { id: user.id },
        select: { passwordHash: true },
      });
      if (fresh?.passwordHash !== user.passwordHash)
        throw new ApiError(
          401,
          "INVALID_CREDENTIALS",
          "Password changed. Sign in again.",
        );
      await tx.session.create({
        data: { sessionToken, userId: user.id, expires },
      });
    });
    const response = ok({ user: safeUser(user) });
    response.cookies.set(sessionCookieName, sessionToken, {
      ...sessionCookieOptions,
      expires,
    });
    return response;
  }
  if (action === "forgot-password" || action === "resend-verification") {
    const { email } = parseAccountInput(
      z.object({ email: accountEmail }).strict(),
      body,
    );
    await rateLimit(`email:${email}`, 3, 3600);
    if (!mailConfigured())
      throw new ApiError(
        503,
        "EMAIL_UNAVAILABLE",
        "Email delivery is not configured.",
      );
    const user = await findAccount(email);
    if (user) {
      const purpose = action === "forgot-password" ? "reset" : "verify";
      const token = randomBytes(32).toString("hex");
      await db.$transaction([
        db.actionToken.deleteMany({ where: { userId: user.id, purpose } }),
        db.actionToken.create({
          data: {
            userId: user.id,
            purpose,
            tokenHash: hashToken(token),
            expiresAt: new Date(Date.now() + 3600000),
          },
        }),
      ]);
      try {
        await sendActionEmail(user.email, purpose, token);
      } catch {
        /* Generic account-recovery response, no user enumeration. */
      }
    }
    return ok({
      message: "If an eligible account exists, an email has been sent.",
    });
  }
  if (action === "reset-password" || action === "verify-email") {
    const tokenSchema = z.string().regex(/^[a-f0-9]{64}$/);
    const data =
      action === "reset-password"
        ? parseAccountInput(
            z.object({ token: tokenSchema, password }).strict(),
            body,
          )
        : parseAccountInput(z.object({ token: tokenSchema }).strict(), body);
    const tokenHash = hashToken(data.token);
    const record = await db.actionToken.findUnique({ where: { tokenHash } });
    const purpose = action === "reset-password" ? "reset" : "verify";
    if (!record || record.purpose !== purpose || record.expiresAt < new Date())
      throw new ApiError(400, "INVALID_TOKEN", "Invalid or expired token.");
    const passwordHash =
      "password" in data ? await hash(data.password as string, 12) : null;
    await db.$transaction(async (tx) => {
      const deleted = await tx.actionToken.deleteMany({
        where: { id: record.id, expiresAt: { gt: new Date() } },
      });
      if (deleted.count !== 1)
        throw new ApiError(400, "INVALID_TOKEN", "Token already used.");
      await tx.user.update({
        where: { id: record.userId },
        data: passwordHash ? { passwordHash } : { emailVerified: new Date() },
      });
      if (passwordHash) {
        await tx.session.deleteMany({ where: { userId: record.userId } });
        await tx.actionToken.deleteMany({
          where: { userId: record.userId, purpose: "reset" },
        });
      }
    });
    return ok({ completed: true });
  }
  throw new ApiError(404, "NOT_FOUND", "Endpoint not found.");
}

async function administration(request: Request, parts: string[]) {
  const actor = await requireEditor();
  const [resource, id] = parts;
  const method = request.method;
  if (method !== "GET") await rateLimit(`admin:${actor.id}`, 100, 60);
  if (id) uuid.parse(id);
  if (resource === "metrics" && method === "GET") {
    const [books, users, reviews, pendingReviews, files] = await Promise.all([
      db.book.count(),
      db.user.count(),
      db.review.count(),
      db.review.count({ where: { status: "PENDING" } }),
      db.bookFile.count(),
    ]);
    return ok({ books, users, reviews, pendingReviews, files });
  }
  if (resource === "audit" && method === "GET")
    return ok(
      await db.auditLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
        include: { actor: { select: { name: true, email: true } } },
      }),
    );
  if (resource === "users") {
    await requireAdmin();
    if (method === "GET")
      return ok(
        (
          await db.user.findMany({ orderBy: { createdAt: "desc" }, take: 200 })
        ).map(safeUser),
      );
    if (method === "PATCH" && id) {
      if (id === actor.id)
        throw new ApiError(
          403,
          "SELF_ROLE_CHANGE",
          "You cannot change your own role.",
        );
      const { role } = z
        .object({ role: z.enum(["USER", "EDITOR", "ADMIN"]) })
        .strict()
        .parse(await json(request));
      const user = await db.user.update({ where: { id }, data: { role } });
      await audit(actor.id, "UPDATE_ROLE", "User", id, { role });
      return ok(safeUser(user));
    }
  }
  if (resource === "reviews") {
    if (method === "GET")
      return ok(
        await db.review.findMany({
          orderBy: { createdAt: "desc" },
          take: 200,
          include: {
            user: { select: { name: true, email: true } },
            book: { select: { title: true, slug: true } },
          },
        }),
      );
    if (id && method === "PATCH") {
      const data = z
        .object({ status: z.enum(["PENDING", "APPROVED", "REJECTED"]) })
        .strict()
        .parse(await json(request));
      const row = await db.review.update({ where: { id }, data });
      await audit(actor.id, "MODERATE", "Review", id);
      return ok(row);
    }
    if (id && method === "DELETE") {
      await db.review.delete({ where: { id } });
      await audit(actor.id, "DELETE", "Review", id);
      return ok({ deleted: true });
    }
  }
  if (resource === "uploads") {
    if (method === "GET")
      return ok(
        await db.bookFile.findMany({
          orderBy: { uploadedAt: "desc" },
          take: 200,
          select: {
            id: true,
            bookId: true,
            format: true,
            originalFilename: true,
            mimeType: true,
            fileSize: true,
            accessPolicy: true,
            rightsStatus: true,
            license: true,
            uploadedAt: true,
          },
        }),
      );
    if (method === "DELETE" && id) {
      const row = await db.bookFile.update({
        where: { id },
        data: { rightsStatus: "REVOKED" },
      });
      await audit(actor.id, "REVOKE", "BookFile", id);
      return ok({ id: row.id, rightsStatus: row.rightsStatus });
    }
    if (method === "POST") {
      try {
        if (
          Number(request.headers.get("content-length") ?? 0) >
          27 * 1024 * 1024
        )
          throw new ApiError(
            413,
            "FILE_TOO_LARGE",
            "Upload maximum is 25 MiB.",
          );
        if (
          !request.headers
            .get("content-type")
            ?.startsWith("multipart/form-data;")
        )
          throw new ApiError(415, "CONTENT_TYPE", "Multipart form required.");
        const form = await new Response(
          new Uint8Array(await boundedBody(request, 27 * 1024 * 1024)),
          { headers: { "Content-Type": request.headers.get("content-type")! } },
        ).formData();
        const file = form.get("file");
        if (
          !(file instanceof File) ||
          file.size === 0 ||
          file.size > 25 * 1024 * 1024
        )
          throw new ApiError(
            400,
            "INVALID_UPLOAD",
            "A file up to 25 MiB is required.",
          );
        const bookId = uuid.parse(form.get("bookId"));
        const book = await db.book.findUnique({ where: { id: bookId } });
        if (!book) throw new ApiError(404, "NOT_FOUND", "Book not found.");
        const bytes = Buffer.from(await file.arrayBuffer());
        const type = await fileTypeFromBuffer(bytes);
        const kind = form.get("kind");
        if (kind === "cover") {
          if (
            file.size > 5 * 1024 * 1024 ||
            !type ||
            !["image/jpeg", "image/png", "image/webp"].includes(type.mime) ||
            (!file.name.toLowerCase().endsWith("." + type.ext) &&
              !(
                type.ext === "jpg" && file.name.toLowerCase().endsWith(".jpeg")
              ))
          )
            throw new ApiError(
              400,
              "INVALID_FILE_TYPE",
              "Cover must be JPEG, PNG or WebP up to 5 MiB.",
            );
          const assetId = randomUUID();
          const key = `covers/${assetId}.${type.ext}`;
          await storeFile(key, bytes, type.mime);
          const url = `/api/covers/${assetId}`;
          await db.auditLog.create({
            data: {
              actorId: actor.id,
              action: "COVER_UPLOAD",
              entity: "Book",
              entityId: bookId,
              metadata: { assetId, key, mimeType: type.mime },
            },
          });
          await db.book.update({
            where: { id: bookId },
            data: { coverUrl: url },
          });
          return ok({ url }, 201);
        }
        const format =
          type?.mime === "application/pdf" && /\.pdf$/i.test(file.name)
            ? "PDF"
            : type?.mime === "application/epub+zip" &&
                /\.epub$/i.test(file.name)
              ? "EPUB"
              : null;
        if (!format)
          throw new ApiError(
            400,
            "INVALID_FILE_TYPE",
            "Only valid PDF or EPUB files are accepted.",
          );
        if (format === "EPUB") await validateEpub(bytes);
        else await validatePdf(bytes);
        const accessPolicy = z
          .enum(["AUTHENTICATED", "ADMIN_ONLY"])
          .parse(form.get("accessPolicy") ?? "AUTHENTICATED");
        const rightsStatus = z
          .literal("AUTHORIZED")
          .parse(form.get("rightsStatus"));
        const license = z
          .string()
          .trim()
          .min(10)
          .max(2000)
          .parse(form.get("license"));
        const key = `books/${bookId}/${randomUUID()}.${format.toLowerCase()}`;
        await storeFile(key, bytes, type!.mime);
        const saved = await db.bookFile.create({
          data: {
            bookId,
            format,
            storageKey: key,
            originalFilename: file.name.slice(0, 200),
            mimeType: type!.mime,
            fileSize: bytes.length,
            checksum: createHash("sha256").update(bytes).digest("hex"),
            accessPolicy,
            rightsStatus,
            license,
          },
        });
        await audit(actor.id, "UPLOAD", "BookFile", saved.id);
        return ok(
          { id: saved.id, format: saved.format, fileSize: saved.fileSize },
          201,
        );
      } catch (error) {
        await audit(actor.id, "UPLOAD_FAILED", "BookFile", undefined, {
          code:
            error instanceof ApiError
              ? error.code
              : error instanceof ZodError
                ? "VALIDATION_ERROR"
                : "UPLOAD_FAILED",
        });
        throw error;
      }
    }
  }
  if (resource === "books") {
    if (method === "GET") {
      const query = new URL(request.url).searchParams;
      const page = Math.max(
        1,
        Math.min(10000, Math.floor(Number(query.get("page")) || 1)),
      );
      const pageSize = Math.max(
        1,
        Math.min(200, Math.floor(Number(query.get("pageSize")) || 200)),
      );
      const search = (query.get("q") ?? "").trim().slice(0, 300);
      const where: Prisma.BookWhereInput = search
        ? {
            OR: [
              { title: { contains: search, mode: "insensitive" } },
              { description: { contains: search, mode: "insensitive" } },
              { isbn: { contains: search, mode: "insensitive" } },
              {
                authors: {
                  some: {
                    author: { name: { contains: search, mode: "insensitive" } },
                  },
                },
              },
            ],
          }
        : {};
      if (query.get("options") === "1") {
        const ids = query.has("ids")
          ? z
              .array(uuid)
              .max(200)
              .parse(query.get("ids")!.split(",").filter(Boolean))
          : null;
        const optionWhere = ids ? { id: { in: ids } } : where;
        const limit = Math.max(
          1,
          Math.min(1000, Math.floor(Number(query.get("limit")) || 1000)),
        );
        const [total, rows] = await db.$transaction([
          db.book.count({ where: optionWhere }),
          db.book.findMany({
            where: optionWhere,
            orderBy: [{ title: "asc" }, { id: "asc" }],
            take: ids ? 200 : limit,
            select: { id: true, title: true, languageCode: true },
          }),
        ]);
        return NextResponse.json(
          {
            data: rows,
            pagination: {
              page: 1,
              pageSize: limit,
              total,
              totalPages: Math.ceil(total / limit),
            },
          },
          { headers: { "Cache-Control": "no-store" } },
        );
      }
      const [total, books] = await db.$transaction([
        db.book.count({ where }),
        db.book.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          include: bookInclude,
        }),
      ]);
      return NextResponse.json(
        {
          data: books.map((b) => ({
            ...serializeBook(b),
            authorIds: b.authors.map((x) => x.authorId),
            genreIds: b.genres.map((x) => x.genreId),
          })),
          pagination: {
            page,
            pageSize,
            total,
            totalPages: Math.ceil(total / pageSize),
          },
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    if (method === "POST" || method === "PATCH") {
      const schema = method === "PATCH" ? bookSchema.partial() : bookSchema;
      const raw = await json(request);
      const parsed =
        method === "PATCH"
          ? suppliedFields(schema.parse(raw), raw)
          : schema.parse(raw);
      const { authorIds, genreIds, ...data } = parsed;
      const relations = {
        ...(authorIds
          ? {
              authors: {
                ...(method === "PATCH" ? { deleteMany: {} } : {}),
                create: authorIds.map((authorId, sortOrder) => ({
                  authorId,
                  sortOrder,
                })),
              },
            }
          : {}),
        ...(genreIds
          ? {
              genres: {
                ...(method === "PATCH" ? { deleteMany: {} } : {}),
                create: genreIds.map((genreId) => ({ genreId })),
              },
            }
          : {}),
      };
      const row =
        method === "POST"
          ? await db.book.create({
              data: { ...data, ...relations } as Prisma.BookCreateInput,
              include: bookInclude,
            })
          : await db.book.update({
              where: { id },
              data: { ...data, ...relations },
              include: bookInclude,
            });
      await audit(
        actor.id,
        method === "POST" ? "CREATE" : "UPDATE",
        "Book",
        row.id,
      );
      return ok(serializeBook(row), method === "POST" ? 201 : 200);
    }
    if (method === "DELETE" && id) {
      await db.book.update({ where: { id }, data: { visibility: "ARCHIVED" } });
      await audit(actor.id, "ARCHIVE", "Book", id);
      return ok({ archived: true });
    }
  }
  if (resource === "authors") {
    if (method === "GET") {
      const query = new URL(request.url).searchParams;
      const q = (query.get("q") ?? "").trim().slice(0, 300);
      const ids = query.has("ids")
        ? z
            .array(uuid)
            .max(200)
            .parse(query.get("ids")!.split(",").filter(Boolean))
        : null;
      return ok(
        await db.author.findMany({
          where: ids
            ? { id: { in: ids } }
            : q
              ? { name: { contains: q, mode: "insensitive" } }
              : {},
          orderBy: [{ name: "asc" }, { id: "asc" }],
          take: ids ? 200 : 100,
          ...(query.get("options") === "1"
            ? { select: { id: true, name: true } }
            : {}),
        }),
      );
    }
    if (method === "POST" || method === "PATCH") {
      const data = await (async () => {
        const raw = await json(request);
        return method === "PATCH"
          ? suppliedFields(authorSchema.partial().parse(raw), raw)
          : authorSchema.parse(raw);
      })();
      const row =
        method === "POST"
          ? await db.author.create({ data: data as Prisma.AuthorCreateInput })
          : await db.author.update({ where: { id }, data });
      await audit(actor.id, method, "Author", row.id);
      return ok(row);
    }
    if (method === "DELETE" && id) {
      await db.author.delete({ where: { id } });
      await audit(actor.id, "DELETE", "Author", id);
      return ok({ deleted: true });
    }
  }
  if (resource === "genres") {
    if (method === "GET")
      return ok(
        await db.genre.findMany({ orderBy: { name: "asc" }, take: 200 }),
      );
    if (method === "POST" || method === "PATCH") {
      const data = await (async () => {
        const raw = await json(request);
        return method === "PATCH"
          ? suppliedFields(genreSchema.partial().parse(raw), raw)
          : genreSchema.parse(raw);
      })();
      const row =
        method === "POST"
          ? await db.genre.create({ data: data as Prisma.GenreCreateInput })
          : await db.genre.update({ where: { id }, data });
      await audit(actor.id, method, "Genre", row.id);
      return ok(row);
    }
    if (method === "DELETE" && id) {
      await db.genre.delete({ where: { id } });
      await audit(actor.id, "DELETE", "Genre", id);
      return ok({ deleted: true });
    }
  }
  if (resource === "collections") {
    if (method === "GET")
      return ok(
        await db.collection.findMany({
          orderBy: { createdAt: "desc" },
          take: 200,
          include: { books: true },
        }),
      );
    if (method === "POST" || method === "PATCH") {
      const { bookIds, ...data } = await (async () => {
        const raw = await json(request);
        return method === "PATCH"
          ? suppliedFields(collectionSchema.partial().parse(raw), raw)
          : collectionSchema.parse(raw);
      })();
      const relations = bookIds
        ? {
            books: {
              ...(method === "PATCH" ? { deleteMany: {} } : {}),
              create: bookIds.map((bookId, sortOrder) => ({
                bookId,
                sortOrder,
              })),
            },
          }
        : {};
      const row =
        method === "POST"
          ? await db.collection.create({
              data: { ...data, ...relations } as Prisma.CollectionCreateInput,
            })
          : await db.collection.update({
              where: { id },
              data: { ...data, ...relations },
            });
      await audit(actor.id, method, "Collection", row.id);
      return ok(row);
    }
    if (method === "DELETE" && id) {
      await db.collection.delete({ where: { id } });
      await audit(actor.id, "DELETE", "Collection", id);
      return ok({ deleted: true });
    }
  }
  throw new ApiError(405, "METHOD_NOT_ALLOWED", "Method not allowed.");
}

export async function handleApi(request: Request) {
  try {
    checkOrigin(request);
    const url = new URL(request.url);
    const parts = url.pathname
      .replace(/^\/api\//, "")
      .split("/")
      .map(decodeURIComponent);
    const [resource, id, sub] = parts;
    if (resource === "auth") return await authentication(request, id);
    if (resource === "admin")
      return await administration(request, parts.slice(1));
    if (
      [
        "me",
        "library",
        "favorites",
        "reader",
        "progress",
        "bookmarks",
        "reviews",
        "files",
      ].includes(resource)
    )
      return await personal(request, parts, url);
    if (request.method !== "GET")
      throw new ApiError(405, "METHOD_NOT_ALLOWED", "Method not allowed.");
    if (resource === "covers" && id) {
      uuid.parse(id);
      const entry = await db.auditLog.findFirst({
        where: {
          action: "COVER_UPLOAD",
          metadata: { path: ["assetId"], equals: id },
        },
        select: { metadata: true, entityId: true },
      });
      if (!entry || !entry.entityId)
        throw new ApiError(404, "NOT_FOUND", "Cover not found.");
      const book = await db.book.findFirst({
        where: { id: entry.entityId, visibility: "PUBLISHED" },
        select: { id: true },
      });
      if (!book) await requireEditor();
      const meta = entry.metadata as { key: string; mimeType: string };
      return new Response(new Uint8Array(await retrieveFile(meta.key)), {
        headers: {
          "Content-Type": meta.mimeType,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, no-store",
        },
      });
    }
    if (resource === "books") {
      if (!id)
        return NextResponse.json(
          await getBooks(Object.fromEntries(url.searchParams)),
        );
      const book = await getBookBySlug(id);
      if (!book) throw new ApiError(404, "NOT_FOUND", "Book not found.");
      if (sub === "reviews")
        return ok(
          await db.review.findMany({
            where: { bookId: book.id, status: "APPROVED" },
            orderBy: [{ createdAt: "desc" }, { id: "asc" }],
            take: 100,
            select: {
              id: true,
              rating: true,
              content: true,
              createdAt: true,
              user: { select: { name: true, image: true } },
            },
          }),
        );
      return ok(book);
    }
    if (resource === "genres") return ok(await getGenres());
    if (resource === "authors") {
      const result = id ? await getAuthorBySlug(id) : await getAuthors();
      if (!result) throw new ApiError(404, "NOT_FOUND", "Author not found.");
      return ok(result);
    }
    if (resource === "collections") {
      const result = id
        ? await getCollectionBySlug(id)
        : await getCollections();
      if (!result)
        throw new ApiError(404, "NOT_FOUND", "Collection not found.");
      return ok(result);
    }
    throw new ApiError(404, "NOT_FOUND", "Endpoint not found.");
  } catch (error) {
    if (error instanceof ApiError)
      return NextResponse.json(
        { error: { code: error.code, message: error.message } },
        {
          status: error.status,
          headers: {
            "Cache-Control": "no-store",
            ...(error.status === 429
              ? { "Retry-After": String(error.retryAfter ?? 900) }
              : {}),
          },
        },
      );
    if (error instanceof ZodError)
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid request.",
            details: error.issues.map((i) => ({
              path: i.path.join("."),
              message: i.message,
            })),
          },
        },
        { status: 400 },
      );
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (["P2002", "P2003"].includes(error.code))
        return NextResponse.json(
          {
            error: {
              code: "CONFLICT",
              message: "Duplicate or referenced record. Check selected values.",
            },
          },
          { status: 409 },
        );
      if (error.code === "P2025")
        return NextResponse.json(
          { error: { code: "NOT_FOUND", message: "Record not found." } },
          { status: 404 },
        );
    }
    console.error("API failure", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Unable to complete request.",
        },
      },
      { status: 500 },
    );
  }
}
