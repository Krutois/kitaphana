import { expect, test } from "@playwright/test";
import { qaDatabase, testBaseURL } from "./fixtures";

function headingText(html: string) {
  return html
    .match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&#x([a-f\d]+);/gi, (_, value: string) =>
      String.fromCodePoint(parseInt(value, 16)),
    )
    .replace(/&#(\d+);/g, (_, value: string) =>
      String.fromCodePoint(Number(value)),
    )
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

test.afterAll(async () => {
  await qaDatabase.$disconnect();
});

test("scaled real catalog reports actual counts and every imported detail route works", async ({
  request,
  playwright,
}) => {
  test.setTimeout(900_000);
  const sources = await qaDatabase.bookSource.findMany({
    select: {
      provider: true,
      externalId: true,
      sourceUrl: true,
      metadataChecksum: true,
      metadataLicense: true,
      bookId: true,
      book: {
        select: {
          id: true,
          slug: true,
          title: true,
          languageCode: true,
          visibility: true,
          readingAvailability: true,
        },
      },
    },
    orderBy: [{ provider: "asc" }, { externalId: "asc" }],
  });
  const uniqueBooks = new Map(
    sources.map((source) => [source.bookId, source.book]),
  );
  expect(
    uniqueBooks.size,
    "The scaling test runs only after the requested initial import target has actually been attempted",
  ).toBeGreaterThanOrEqual(Number(process.env.IMPORT_EXPECTED_MIN ?? 500));
  expect(
    new Set(sources.map((source) => `${source.provider}:${source.externalId}`))
      .size,
  ).toBe(sources.length);
  expect(
    sources
      .filter(
        (source) =>
          !/^https:\/\//.test(source.sourceUrl) ||
          !/^[a-f0-9]{64}$/.test(source.metadataChecksum) ||
          !source.metadataLicense,
      )
      .map((source) => `${source.provider}:${source.externalId}`),
  ).toEqual([]);
  const actual = {
    importedBooks: uniqueBooks.size,
    importedSources: sources.length,
    readable: [...uniqueBooks.values()].filter(
      (book) => book.readingAvailability === "AVAILABLE",
    ).length,
    metadataOnly: [...uniqueBooks.values()].filter(
      (book) => book.readingAvailability === "METADATA_ONLY",
    ).length,
    kazakh: [...uniqueBooks.values()].filter(
      (book) => book.languageCode === "kk",
    ).length,
    failedItems: await qaDatabase.importItem.count({
      where: { status: "FAILED" },
    }),
  };
  console.log(`REAL_LIBRARY_COUNTS ${JSON.stringify(actual)}`);
  const published = [...uniqueBooks.values()].filter(
    (book) => book.visibility === "PUBLISHED",
  );
  const failures: string[] = [];
  const sampleLimit = Number(
    process.env.IMPORT_DETAIL_SAMPLE ?? published.length,
  );
  const checkedBooks = published
    .filter(
      (_, index) =>
        index % Math.max(1, Math.floor(published.length / sampleLimit)) === 0,
    )
    .slice(0, sampleLimit);
  console.log(
    `DETAIL_SCOPE ${checkedBooks.length}/${published.length} actual published records`,
  );
  // Bounded local concurrency, never a scrape of the external source providers.
  for (let index = 0; index < checkedBooks.length; index += 2) {
    await Promise.all(
      checkedBooks.slice(index, index + 2).map(async (book) => {
        const api = await request.get(`/api/books/${book.slug}`);
        if (!api.ok()) {
          failures.push(`${book.slug}: API ${api.status()}`);
          return;
        }
        const response = await api.json();
        await api.dispose();
        if (response.data.id !== book.id || response.data.title !== book.title)
          failures.push(`${book.slug}: metadata/identity mismatch`);
        if (
          JSON.stringify(response).match(/storageKey|workerToken|contentFile/)
        )
          failures.push(`${book.slug}: private field leaked`);
        if (
          response.data.readingAvailability === "AVAILABLE" &&
          !response.data.files.length
        )
          failures.push(`${book.slug}: readable without a permitted file`);
        const html = await request.get(`/en/books/${book.slug}`);
        if (!html.ok())
          failures.push(`${book.slug}: detail HTML ${html.status()}`);
        else if (
          headingText(await html.text()) !==
          book.title.replace(/\s+/g, " ").trim()
        )
          failures.push(
            `${book.slug}: rendered title does not match its source-linked book`,
          );
        await html.dispose();
      }),
    );
  }
  expect(failures).toEqual([]);
  const catalogIds = new Set<string>();
  let total = 0;
  for (let page = 1; ; page++) {
    const response = await request.get(
      `/api/books?sort=title&pageSize=48&page=${page}`,
    );
    expect(response.ok()).toBeTruthy();
    const result = await response.json();
    await response.dispose();
    total = result.pagination.total;
    const repeatedIds: string[] = [];
    for (const book of result.data) {
      if (catalogIds.has(book.id)) repeatedIds.push(book.id);
      catalogIds.add(book.id);
    }
    expect(repeatedIds).toEqual([]);
    if (page >= result.pagination.totalPages) break;
  }
  expect(catalogIds.size).toBe(total);
  expect(
    published
      .filter((book) => !catalogIds.has(book.id))
      .map((book) => book.slug),
  ).toEqual([]);
  const alice = sources.find(
    (source) => source.provider === "GUTENBERG" && source.externalId === "11",
  )!;
  // The full in-memory ID audit can exceed the server keep-alive timeout.
  // Use a fresh connection for the independent search checks, without retries.
  const searchRequest = await playwright.request.newContext({
    baseURL: testBaseURL,
  });
  try {
    const found = (
      await (
        await searchRequest.get(
          `/api/books?q=${encodeURIComponent("Alice's Adventures in Wonderland")}&language=en`,
        )
      ).json()
    ).data;
    expect(found.map((book: { id: string }) => book.id)).toContain(
      alice.bookId,
    );
    const authorIds = new Set<string>();
    for (let page = 1; ; page++) {
      const response = await searchRequest.get(
        `/api/books?q=Carroll&language=en&pageSize=48&page=${page}`,
      );
      expect(response.ok()).toBe(true);
      const result = await response.json();
      for (const book of result.data) authorIds.add(book.id);
      if (page >= result.pagination.totalPages) break;
    }
    expect(authorIds.has(alice.bookId)).toBe(true);
    const kk = (
      await (
        await searchRequest.get("/api/books?language=kk&pageSize=48")
      ).json()
    ).data;
    expect(kk.length).toBeGreaterThan(0);
    expect(
      kk.every((book: { languageCode: string }) => book.languageCode === "kk"),
    ).toBe(true);
  } finally {
    await searchRequest.dispose();
  }
});
