import { expect, test, type APIRequestContext } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { qaDatabase } from "./fixtures";
import { sendChunked } from "./chunked-request";

const baseURL = process.env.TEST_BASE_URL ?? "http://127.0.0.1:3000";
const origin = new URL(baseURL).origin;
const headers = { Origin: origin };
const createdEmails = new Set<string>();
type Book = {
  id: string;
  slug: string;
  title: string;
  readingAvailability: string;
  files: { id: string; format: string }[];
};

test.afterEach(async () => {
  if (createdEmails.size)
    await qaDatabase.user.deleteMany({
      where: { email: { in: [...createdEmails] } },
    });
  createdEmails.clear();
});
test.afterAll(async () => {
  await qaDatabase.$disconnect();
});

async function catalog(request: APIRequestContext, readable = false) {
  const response = await request.get(
    `/api/books?pageSize=48${readable ? "&availability=AVAILABLE" : ""}`,
  );
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()).data as Book[];
}

async function signIn(request: APIRequestContext) {
  const identity = randomUUID();
  const email = `qa-${identity}@example.test`;
  const password = `Qa-${identity}!`;
  createdEmails.add(email);
  const register = await request.post("/api/auth/register", {
    headers,
    data: { name: "QA Reader", email, password },
  });
  expect(register.ok(), await register.text()).toBeTruthy();
  const login = await request.post("/api/auth/login", {
    headers,
    data: { email, password },
  });
  expect(login.ok(), await login.text()).toBeTruthy();
  return { email, password };
}

test("catalog performs server search, stable pagination and hides private storage", async ({
  request,
}) => {
  const books = await catalog(request);
  expect(books.length).toBeGreaterThan(0);
  const response = await request.get("/api/books?page=1&pageSize=2&sort=title");
  const first = await response.json();
  expect(first.data.length).toBeLessThanOrEqual(2);
  expect(first.pagination.total).toBeGreaterThanOrEqual(books.length);
  if (first.pagination.total > 2) {
    const second = await (
      await request.get("/api/books?page=2&pageSize=2&sort=title")
    ).json();
    expect(second.data.map((book: Book) => book.id)).not.toContain(
      first.data[0].id,
    );
  }
  const search = await (
    await request.get(`/api/books?q=${encodeURIComponent(books[0].title)}`)
  ).json();
  expect(search.data.map((book: Book) => book.id)).toContain(books[0].id);
  const absent = await (
    await request.get(`/api/books?q=${randomUUID()}`)
  ).json();
  expect(absent.data).toEqual([]);
  const detail = await request.get(`/api/books/${books[0].slug}`);
  expect(detail.ok()).toBeTruthy();
  const body = await detail.text();
  expect(body).not.toMatch(/storageKey|passwordHash|sessionToken/);
});

test("anonymous requests cannot access personal data, admin or private books", async ({
  request,
}) => {
  const providers = await request.get("/api/auth/providers");
  expect(providers.ok()).toBeTruthy();
  expect(await providers.json()).not.toHaveProperty("email");
  for (const path of [
    "/api/me",
    "/api/library",
    "/api/favorites",
    "/api/admin/metrics",
  ]) {
    expect((await request.get(path)).status(), path).toBe(401);
  }
  const books = await catalog(request, true);
  const readable = books.find((book) => book.files.length > 0);
  expect(
    readable,
    "the actual catalog must contain an authorized readable edition",
  ).toBeTruthy();
  expect(
    (await request.get(`/api/files/${readable!.files[0].id}`)).status(),
  ).toBe(401);
});

test("mutations reject missing and foreign Origin before changing state", async ({
  request,
}) => {
  const rejectedHeaders: Record<string, string>[] = [
    {},
    { Origin: "https://attacker.example" },
  ];
  for (const requestHeaders of rejectedHeaders) {
    const response = await request.post("/api/auth/login", {
      headers: requestHeaders,
      data: { email: "nobody@example.test", password: "invalid" },
    });
    expect(response.status()).toBe(403);
    expect((await response.json()).error.code).toBe("INVALID_ORIGIN");
  }
});

test("oversized chunked JSON is rejected without Content-Length", async ({
  request,
}) => {
  const response = await sendChunked(
    "/api/auth/login",
    { ...headers, "Content-Type": "application/json" },
    [
      Buffer.from('{"email":"'),
      Buffer.alloc(120_000, 0x61),
      Buffer.from('","password":"Long-password-12345"}'),
    ],
  );
  expect(response.status, response.body).toBe(413);
  expect(JSON.parse(response.body).error.code).toBe("BODY_TOO_LARGE");
  expect((await request.get("/api/books")).ok()).toBeTruthy();
});

test("simultaneous registrations with the same normalized email create one account", async ({
  request,
}) => {
  const identity = randomUUID();
  const email = `qa-${identity}@example.test`;
  createdEmails.add(email);
  const responses = await Promise.all(
    [email, ` ${email.toUpperCase()} `].map((value) =>
      request.post("/api/auth/register", {
        headers,
        data: { name: "QA Reader", email: value, password: `Qa-${identity}!` },
      }),
    ),
  );
  expect(responses.map((response) => response.status()).sort()).toEqual([
    201, 409,
  ]);
  const rejected = responses.find((response) => response.status() === 409)!;
  expect((await rejected.json()).error.code).toBe("REGISTRATION_UNAVAILABLE");
  expect(
    await qaDatabase.user.count({
      where: { email: { equals: email, mode: "insensitive" } },
    }),
  ).toBe(1);
});

test("registration validates passwords and login persists a database session", async ({
  request,
}) => {
  const invalid = await request.post("/api/auth/register", {
    headers,
    data: {
      name: "QA",
      email: `qa-${randomUUID()}@example.test`,
      password: "short",
    },
  });
  expect(invalid.status()).toBe(400);
  const user = await signIn(request);
  const me = await request.get("/api/me");
  expect(me.ok()).toBeTruthy();
  expect((await me.json()).data.user.email).toBe(user.email);
  const authSession = await request.get("/api/auth/session");
  expect(authSession.ok()).toBeTruthy();
  expect((await authSession.json()).user.email).toBe(user.email);
  const cookies = (await request.storageState()).cookies;
  const session = cookies.find((cookie) =>
    cookie.name.includes("session-token"),
  );
  expect(session?.httpOnly).toBe(true);
  expect(session?.sameSite).toBe("Lax");
  expect(
    session?.value.split(".").length,
    "opaque session token should not be a JWT",
  ).toBe(1);
  expect((await request.get("/api/admin/users")).status()).toBe(403);
  expect((await request.get("/api/admin/metrics")).status()).toBe(403);
  expect(
    (await request.post("/api/auth/logout", { headers, data: {} })).ok(),
  ).toBeTruthy();
  expect((await request.get("/api/me")).status()).toBe(401);
});

test("favorites and shelves persist independently and cannot leak to a second account", async ({
  request,
  playwright,
}) => {
  await signIn(request);
  const book = (await catalog(request))[0];
  expect(
    (
      await request.put(`/api/favorites/${book.id}`, { headers, data: {} })
    ).ok(),
  ).toBeTruthy();
  expect(
    (
      await request.put(`/api/library/${book.id}`, {
        headers,
        data: { status: "READING" },
      })
    ).ok(),
  ).toBeTruthy();
  let favorites = (await (await request.get("/api/favorites")).json()).data;
  expect(favorites.map((entry: { bookId: string }) => entry.bookId)).toContain(
    book.id,
  );
  expect(
    (
      await request.put(`/api/library/${book.id}`, {
        headers,
        data: { status: "COMPLETED" },
      })
    ).ok(),
  ).toBeTruthy();
  const library = (
    await (await request.get("/api/library?status=COMPLETED")).json()
  ).data;
  expect(
    library.find((entry: { bookId: string }) => entry.bookId === book.id)
      .status,
  ).toBe("COMPLETED");
  favorites = (await (await request.get("/api/favorites")).json()).data;
  expect(favorites.map((entry: { bookId: string }) => entry.bookId)).toContain(
    book.id,
  );
  const second = await playwright.request.newContext({ baseURL });
  try {
    await signIn(second);
    expect((await (await second.get("/api/favorites")).json()).data).toEqual(
      [],
    );
    expect((await (await second.get("/api/library")).json()).data).toEqual([]);
  } finally {
    await second.dispose();
  }
  expect(
    (await request.delete(`/api/library/${book.id}`, { headers })).ok(),
  ).toBeTruthy();
  expect(
    (await request.delete(`/api/favorites/${book.id}`, { headers })).ok(),
  ).toBeTruthy();
});

test("reviews validate ratings and pending reviews do not affect public averages", async ({
  request,
}) => {
  await signIn(request);
  const book = (await catalog(request))[0];
  const before = (await (await request.get(`/api/books/${book.slug}`)).json())
    .data;
  const invalid = await request.put(`/api/reviews/${book.id}`, {
    headers,
    data: { rating: 6, content: "This should fail validation." },
  });
  expect(invalid.status()).toBe(400);
  const review = await request.put(`/api/reviews/${book.id}`, {
    headers,
    data: {
      rating: 5,
      content: "An integration test review awaiting moderation.",
    },
  });
  expect(review.ok(), await review.text()).toBeTruthy();
  const after = (await (await request.get(`/api/books/${book.slug}`)).json())
    .data;
  expect(after.rating).toBe(before.rating);
  expect(after.reviewCount).toBe(before.reviewCount);
  expect(
    (await request.delete(`/api/reviews/${book.id}`, { headers })).ok(),
  ).toBeTruthy();
});

test("authorized files load and progress enforces the selected file format", async ({
  request,
  playwright,
}) => {
  await signIn(request);
  const source = await qaDatabase.bookSource.findUniqueOrThrow({
    where: {
      provider_externalId: { provider: "GUTENBERG", externalId: "21076" },
    },
    select: { book: { select: { slug: true } } },
  });
  const book = (
    await (await request.get(`/api/books/${source.book.slug}`)).json()
  ).data as Book;
  expect(
    book,
    "the actual catalog must include an authorized PDF edition",
  ).toBeTruthy();
  const file = book!.files.find((entry) => entry.format === "PDF")!;
  const pdf = await request.get(`/api/files/${file.id}`);
  expect(pdf.ok(), await pdf.text()).toBeTruthy();
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  const invalid = await request.put(`/api/progress/${book!.id}`, {
    headers,
    data: {
      bookFileId: file.id,
      locationType: "EPUB_CFI",
      epubCfi: "epubcfi(/6/2!/4/1:0)",
      progressPercent: 20,
    },
  });
  expect(invalid.status()).toBe(400);
  const saved = await request.put(`/api/progress/${book!.id}`, {
    headers,
    data: {
      bookFileId: file.id,
      locationType: "PDF_PAGE",
      pdfPage: 1,
      progressPercent: 25,
    },
  });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  const progress = (
    await (await request.get(`/api/progress/${book!.id}`)).json()
  ).data;
  expect(progress).toMatchObject({
    bookFileId: file.id,
    locationType: "PDF_PAGE",
    pdfPage: 1,
    progressPercent: 25,
  });
  const bookmark = await request.post(`/api/bookmarks/${book!.id}`, {
    headers,
    data: { bookFileId: file.id, pdfPage: 1, label: "QA bookmark" },
  });
  expect(bookmark.ok(), await bookmark.text()).toBeTruthy();
  const bookmarkId = (await bookmark.json()).data.id;
  const second = await playwright.request.newContext({ baseURL });
  try {
    await signIn(second);
    expect(
      (await (await second.get(`/api/progress/${book!.id}`)).json()).data,
    ).toBeNull();
    expect(
      (await (await second.get(`/api/bookmarks/${book!.id}`)).json()).data,
    ).toEqual([]);
    // Deleting an unknown/foreign record may be idempotent; ownership is proved by retaining the original.
    await second.delete(`/api/bookmarks/${book!.id}/${bookmarkId}`, {
      headers,
    });
    expect(
      (
        await (await request.get(`/api/bookmarks/${book!.id}`)).json()
      ).data.some((mark: { id: string }) => mark.id === bookmarkId),
    ).toBe(true);
  } finally {
    await second.dispose();
  }
  expect(
    (
      await request.delete(`/api/bookmarks/${book!.id}/${bookmarkId}`, {
        headers,
      })
    ).ok(),
  ).toBeTruthy();
});

test("repeated invalid logins are limited by a persisted, hashed identity", async ({
  request,
}) => {
  test.setTimeout(90_000);
  const email = `qa-limit-${randomUUID()}@example.test`;
  const key = createHash("sha256")
    .update(`utc-v2:login:${email}`)
    .digest("hex");
  try {
    for (let index = 0; index < 10; index++) {
      const attempt = await request.post("/api/auth/login", {
        headers,
        data: { email, password: "Invalid-password-12345!" },
      });
      expect(attempt.status()).toBe(401);
    }
    const blocked = await request.post("/api/auth/login", {
      headers,
      data: { email, password: "Invalid-password-12345!" },
    });
    expect(blocked.status()).toBe(429);
    expect(blocked.headers()["retry-after"]).toBeTruthy();
    expect((await blocked.json()).error.code).toBe("RATE_LIMITED");
    const record = await qaDatabase.rateLimit.findUniqueOrThrow({
      where: { key },
    });
    expect(record.count).toBe(11);
    expect(record.key).not.toContain(email);
  } finally {
    await qaDatabase.rateLimit.deleteMany({ where: { key } });
  }
});
