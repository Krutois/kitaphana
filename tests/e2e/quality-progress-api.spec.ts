import { expect, request as requests, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import {
  createFixtureUser,
  deleteFixtureUser,
  mutationHeaders as headers,
  qaDatabase,
  testBaseURL,
} from "./fixtures";
import { hashToken, rateLimit, rateLimitKey } from "../../src/lib/security";

test.afterAll(async () => {
  await qaDatabase.$disconnect();
});

async function genuinePdf() {
  const source = await qaDatabase.bookSource.findUniqueOrThrow({
    where: {
      provider_externalId: { provider: "GUTENBERG", externalId: "21076" },
    },
    include: {
      book: {
        include: {
          files: { where: { format: "PDF", rightsStatus: "AUTHORIZED" } },
        },
      },
    },
  });
  expect(source.book.files.length).toBeGreaterThan(0);
  return { book: source.book, file: source.book.files[0] };
}

test("concurrent devices cannot overwrite initial or newer progress with stale or missing versions", async ({
  request,
}) => {
  const user = await createFixtureUser(request);
  const other = await requests.newContext({
    baseURL: testBaseURL,
    storageState: await request.storageState(),
  });
  const { book, file } = await genuinePdf();
  const position = (page: number, version: string | null) => ({
    bookFileId: file.id,
    locationType: "PDF_PAGE",
    pdfPage: page,
    progressPercent: page,
    expectedUpdatedAt: version,
    expectedUserId: user.id,
  });
  try {
    const initial = await Promise.all([
      request.put(`/api/progress/${book.id}`, {
        headers,
        data: position(1, null),
      }),
      other.put(`/api/progress/${book.id}`, {
        headers,
        data: position(2, null),
      }),
    ]);
    expect(initial.map((r) => r.status()).sort()).toEqual([200, 409]);
    const first = (await (await request.get(`/api/progress/${book.id}`)).json())
      .data;
    const saves = await Promise.all([
      request.put(`/api/progress/${book.id}`, {
        headers,
        data: position(3, first.updatedAt),
      }),
      other.put(`/api/progress/${book.id}`, {
        headers,
        data: position(4, first.updatedAt),
      }),
    ]);
    expect(saves.map((r) => r.status()).sort()).toEqual([200, 409]);
    const accepted = (await saves.find((r) => r.status() === 200)!.json()).data;
    const rejected = await saves.find((r) => r.status() === 409)!.json();
    expect(rejected.error.code).toBe("PROGRESS_CONFLICT");
    expect(rejected.data.current.updatedAt).toBe(accepted.updatedAt);
    expect(new Date(accepted.updatedAt).getTime()).toBeGreaterThan(
      new Date(first.updatedAt).getTime(),
    );
    const stale = await request.put(`/api/progress/${book.id}`, {
      headers,
      data: position(1, first.updatedAt),
    });
    expect(stale.status()).toBe(409);
    const { expectedUpdatedAt: _ignored, ...withoutVersion } = position(
      1,
      null,
    );
    void _ignored;
    expect(
      (
        await request.put(`/api/progress/${book.id}`, {
          headers,
          data: withoutVersion,
        })
      ).status(),
    ).toBe(409);
    const persisted = (
      await (await request.get(`/api/progress/${book.id}`)).json()
    ).data;
    expect(persisted.updatedAt).toBe(accepted.updatedAt);
    expect(persisted.pdfPage).toBe(accepted.pdfPage);
  } finally {
    await other.dispose();
    await deleteFixtureUser(user.id);
  }
});

test("a draft from a different signed-in account cannot create progress or disclose another user's position", async ({
  request,
}) => {
  const a = await createFixtureUser(request);
  const bContext = await requests.newContext({ baseURL: testBaseURL });
  const b = await createFixtureUser(bContext);
  const { book, file } = await genuinePdf();
  try {
    const result = await bContext.put(`/api/progress/${book.id}`, {
      headers,
      data: {
        bookFileId: file.id,
        locationType: "PDF_PAGE",
        pdfPage: 2,
        progressPercent: 2,
        expectedUpdatedAt: null,
        expectedUserId: a.id,
      },
    });
    expect(result.status()).toBe(409);
    const body = await result.json();
    expect(body.error.code).toBe("SESSION_CHANGED");
    expect(body.data).toBeUndefined();
    const bookmark = await bContext.post(`/api/bookmarks/${book.id}`, {
      headers,
      data: {
        bookFileId: file.id,
        pdfPage: 2,
        label: "QA stale account draft",
        expectedUserId: a.id,
      },
    });
    expect(bookmark.status()).toBe(409);
    expect((await bookmark.json()).error.code).toBe("SESSION_CHANGED");
    expect(
      await qaDatabase.bookmark.count({
        where: { userId: { in: [a.id, b.id] } },
      }),
    ).toBe(0);
    expect(
      (await (await bContext.get(`/api/progress/${book.id}`)).json()).data,
    ).toBeNull();
    expect(
      await qaDatabase.readingProgress.count({
        where: { userId: { in: [a.id, b.id] } },
      }),
    ).toBe(0);
  } finally {
    await bContext.dispose();
    await deleteFixtureUser(a.id);
    await deleteFixtureUser(b.id);
  }
});

test("actual PDF bounds protect progress and bookmarks, and malformed EPUB CFIs are rejected", async ({
  request,
}) => {
  const user = await createFixtureUser(request);
  const { book, file } = await genuinePdf();
  try {
    expect(
      (
        await request.post(`/api/bookmarks/${book.id}`, {
          headers,
          data: {
            bookFileId: file.id,
            pdfPage: 100000,
            label: "QA invalid bound",
          },
        })
      ).status(),
    ).toBe(400);
    expect(
      (
        await request.put(`/api/progress/${book.id}`, {
          headers,
          data: {
            bookFileId: file.id,
            locationType: "PDF_PAGE",
            pdfPage: 100000,
            progressPercent: 100,
            expectedUpdatedAt: null,
          },
        })
      ).status(),
    ).toBe(400);
    const epubSource = await qaDatabase.bookSource.findUniqueOrThrow({
      where: {
        provider_externalId: { provider: "GUTENBERG", externalId: "11" },
      },
      include: { book: { include: { files: { where: { format: "EPUB" } } } } },
    });
    const invalid = await request.put(`/api/progress/${epubSource.bookId}`, {
      headers,
      data: {
        bookFileId: epubSource.book.files[0].id,
        locationType: "EPUB_CFI",
        epubCfi: "epubcfi(not a valid location",
        progressPercent: 1,
        expectedUpdatedAt: null,
      },
    });
    expect(invalid.status()).toBe(400);
    expect(
      await qaDatabase.bookmark.count({ where: { userId: user.id } }),
    ).toBe(0);
  } finally {
    await deleteFixtureUser(user.id);
  }
});

test("corrupted PDF magic cannot become an uploaded readable file", async ({
  request,
}) => {
  const user = await createFixtureUser(request, "ADMIN");
  const book = await qaDatabase.book.create({
    data: {
      slug: `qa-corrupt-${randomUUID()}`,
      title: "QA corrupted upload fixture",
      description: "Disposable validation fixture; never a real catalog work.",
      visibility: "DRAFT",
    },
  });
  try {
    const result = await request.post("/api/admin/uploads", {
      headers,
      multipart: {
        bookId: book.id,
        rightsStatus: "AUTHORIZED",
        accessPolicy: "AUTHENTICATED",
        license: "QA-only malformed bytes; no literary text.",
        file: {
          name: "broken.pdf",
          mimeType: "application/pdf",
          buffer: Buffer.from(
            "%PDF-1.7\nThis is deliberately not a PDF object graph.\n%%EOF",
          ),
        },
      },
    });
    expect(result.status(), await result.text()).toBe(400);
    expect((await result.json()).error.code).toBe("INVALID_PDF");
    expect(
      await qaDatabase.bookFile.count({ where: { bookId: book.id } }),
    ).toBe(0);
  } finally {
    await qaDatabase.book.delete({ where: { id: book.id } });
    await deleteFixtureUser(user.id);
  }
});

test("PDF positions use each uploaded file's actual length instead of shared book metadata", async ({
  request,
}) => {
  const user = await createFixtureUser(request, "ADMIN");
  const book = await qaDatabase.book.create({
    data: {
      slug: `qa-pdf-length-${randomUUID()}`,
      title: "QA original PDF validation fixture",
      description: "Disposable original CC0 validation text.",
      visibility: "PUBLISHED",
      pageCount: 1,
    },
  });
  try {
    const fileIds: string[] = [];
    for (const pages of [1, 3]) {
      const document = await PDFDocument.create();
      for (let number = 1; number <= pages; number++)
        document
          .addPage()
          .drawText(`Original QA fixture, page ${number}. CC0.`);
      const uploaded = await request.post("/api/admin/uploads", {
        headers,
        multipart: {
          bookId: book.id,
          rightsStatus: "AUTHORIZED",
          accessPolicy: "AUTHENTICATED",
          license: "Original QA test text, CC0.",
          file: {
            name: `original-${pages}.pdf`,
            mimeType: "application/pdf",
            buffer: Buffer.from(await document.save()),
          },
        },
      });
      expect(uploaded.status(), await uploaded.text()).toBe(201);
      fileIds.push((await uploaded.json()).data.id);
    }
    await qaDatabase.book.update({
      where: { id: book.id },
      data: { pageCount: 999, readingAvailability: "AVAILABLE" },
    });
    const wrongShort = await request.put(`/api/progress/${book.id}`, {
      headers,
      data: {
        bookFileId: fileIds[0],
        locationType: "PDF_PAGE",
        pdfPage: 2,
        progressPercent: 2,
        expectedUpdatedAt: null,
      },
    });
    expect(wrongShort.status()).toBe(400);
    expect(
      (
        await request.post(`/api/bookmarks/${book.id}`, {
          headers,
          data: {
            bookFileId: fileIds[0],
            pdfPage: 2,
            label: "QA invalid short file",
          },
        })
      ).status(),
    ).toBe(400);
    await qaDatabase.book.update({
      where: { id: book.id },
      data: { pageCount: 1 },
    });
    expect(
      (
        await request.put(`/api/progress/${book.id}`, {
          headers,
          data: {
            bookFileId: fileIds[1],
            locationType: "PDF_PAGE",
            pdfPage: 3,
            progressPercent: 100,
            expectedUpdatedAt: null,
          },
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await request.post(`/api/bookmarks/${book.id}`, {
          headers,
          data: {
            bookFileId: fileIds[1],
            pdfPage: 3,
            label: "QA final actual page",
          },
        })
      ).status(),
    ).toBe(201);
  } finally {
    await qaDatabase.book.delete({ where: { id: book.id } });
    await deleteFixtureUser(user.id);
  }
});

for (const zone of ["UTC", "Asia/Qyzylorda", "America/New_York"]) {
  test(`rate windows enforce the same real database budget in ${zone}`, async () => {
    const key = `qa-quality-${randomUUID()}`;
    try {
      await qaDatabase.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('TimeZone', ${zone}, true)`;
        await rateLimit(key, 2, 900, tx);
        await rateLimit(key, 2, 900, tx);
        await expect(rateLimit(key, 2, 900, tx)).rejects.toMatchObject({
          status: 429,
          code: "RATE_LIMITED",
        });
        const row = await tx.rateLimit.findUniqueOrThrow({
          where: { key: rateLimitKey(key) },
        });
        expect(row.count).toBe(3);
        expect(row.resetAt.getTime() - Date.now()).toBeGreaterThan(850000);
        expect(row.resetAt.getTime() - Date.now()).toBeLessThan(920000);
        await tx.rateLimit.update({
          where: { key: row.key },
          data: { resetAt: new Date(Date.now() - 1000) },
        });
        await rateLimit(key, 2, 900, tx);
        expect(
          (await tx.rateLimit.findUniqueOrThrow({ where: { key: row.key } }))
            .count,
        ).toBe(1);
      });
    } finally {
      await qaDatabase.rateLimit.deleteMany({
        where: { key: { in: [rateLimitKey(key), hashToken(key)] } },
      });
    }
  });
}

test("an active legacy rate budget survives UTC-key migration", async () => {
  const key = `qa-quality-legacy-${randomUUID()}`;
  try {
    await qaDatabase.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('TimeZone', 'Asia/Qyzylorda', true)`;
      await tx.$executeRaw`INSERT INTO "RateLimit" ("key", "count", "resetAt") VALUES (${hashToken(key)}, 3, (NOW() + interval '10 minutes')::timestamp)`;
      await expect(rateLimit(key, 3, 900, tx)).rejects.toMatchObject({
        status: 429,
        code: "RATE_LIMITED",
      });
      expect(
        (
          await tx.rateLimit.findUniqueOrThrow({
            where: { key: hashToken(key) },
          })
        ).count,
      ).toBe(3);
      expect(
        (
          await tx.rateLimit.findUniqueOrThrow({
            where: { key: rateLimitKey(key) },
          })
        ).count,
      ).toBe(4);
    });
  } finally {
    await qaDatabase.rateLimit.deleteMany({
      where: { key: { in: [hashToken(key), rateLimitKey(key)] } },
    });
  }
});

test("authenticated byte ranges match the original authorized PDF and reject unsatisfiable ranges", async ({
  request,
}) => {
  const user = await createFixtureUser(request);
  const { file } = await genuinePdf();
  try {
    const response = await request.get(`/api/files/${file.id}`);
    expect(response.status()).toBe(200);
    const original = await response.body();
    for (const [range, start, end] of [
      ["bytes=0-99", 0, 100],
      ["bytes=100-199", 100, 200],
      ["bytes=-100", original.length - 100, original.length],
      [
        `bytes=${original.length - 100}-`,
        original.length - 100,
        original.length,
      ],
    ] as const) {
      const partial = await request.get(`/api/files/${file.id}`, {
        headers: { Range: range, "Accept-Encoding": "identity" },
      });
      expect(partial.status()).toBe(206);
      expect(await partial.body()).toEqual(original.subarray(start, end));
      expect(partial.headers()["accept-ranges"]).toBe("bytes");
      if (partial.headers()["content-length"] !== undefined)
        expect(partial.headers()["content-length"]).toBe(String(end - start));
      else expect(partial.headers()["transfer-encoding"]).toBe("chunked");
      expect(partial.headers()["content-range"]).toBe(
        `bytes ${start}-${end - 1}/${original.length}`,
      );
    }
    const head = await request.head(`/api/files/${file.id}`, {
      headers: { "Accept-Encoding": "identity" },
    });
    expect(head.status()).toBe(200);
    expect(await head.body()).toHaveLength(0);
    expect(head.headers()["accept-ranges"]).toBe("bytes");
    if (head.headers()["content-length"] !== undefined)
      expect(head.headers()["content-length"]).toBe(String(original.length));
    // Next's HTTP adapter may omit Content-Length on a streamed response.
    // Require the exact total through a ranged HEAD instead of assuming a wire framing header.
    const rangedHead = await request.head(`/api/files/${file.id}`, {
      headers: { Range: "bytes=0-0", "Accept-Encoding": "identity" },
    });
    expect(rangedHead.status()).toBe(206);
    expect(await rangedHead.body()).toHaveLength(0);
    expect(rangedHead.headers()["content-range"]).toBe(
      `bytes 0-0/${original.length}`,
    );
    const invalid = await request.get(`/api/files/${file.id}`, {
      headers: { Range: `bytes=${original.length + 1}-` },
    });
    expect(invalid.status()).toBe(416);
    expect(invalid.headers()["content-range"]).toBe(
      `bytes */${original.length}`,
    );
  } finally {
    await deleteFixtureUser(user.id);
  }
});
