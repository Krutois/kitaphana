import { expect, test } from "@playwright/test";
import { qaDatabase } from "./fixtures";

test.afterAll(async () => {
  await qaDatabase.$disconnect();
});

test("actual catalog integrity and representative search latency", async ({
  request,
}) => {
  test.setTimeout(180_000);
  const counts = await qaDatabase.$queryRaw<
    { books: bigint; sources: bigint; sourceBooks: bigint }[]
  >`
    SELECT (SELECT count(*) FROM "Book") AS books,
      (SELECT count(*) FROM "BookSource") AS sources,
      (SELECT count(DISTINCT "bookId") FROM "BookSource") AS "sourceBooks"`;
  expect(Number(counts[0].sourceBooks)).toBeGreaterThanOrEqual(
    Number(process.env.IMPORT_EXPECTED_MIN ?? 500),
  );
  const orphans = await qaDatabase.$queryRaw<{ count: bigint }[]>`
    SELECT count(*) AS count FROM "BookSource" s LEFT JOIN "Book" b ON b.id=s."bookId" WHERE b.id IS NULL`;
  expect(Number(orphans[0].count)).toBe(0);
  const duplicates = await qaDatabase.$queryRaw<{ count: bigint }[]>`
    SELECT count(*) AS count FROM (SELECT provider,"externalId" FROM "BookSource" GROUP BY provider,"externalId" HAVING count(*)>1) d`;
  expect(Number(duplicates[0].count)).toBe(0);
  const readableWithoutFile = await qaDatabase.$queryRaw<{ count: bigint }[]>`
    SELECT count(*) AS count FROM "Book" b WHERE b."sampleContent"=false AND b."readingAvailability"='AVAILABLE'
      AND EXISTS (SELECT 1 FROM "BookSource" s WHERE s."bookId"=b.id)
      AND NOT EXISTS (SELECT 1 FROM "BookFile" f JOIN "BookRights" r ON r."bookFileId"=f.id WHERE f."bookId"=b.id AND r.status='AUTHORIZED')`;
  expect(Number(readableWithoutFile[0].count)).toBe(0);
  const durations: number[] = [];
  const searches = [
    "Alice",
    "Carroll",
    "Dickens",
    "Tolstoy",
    "Қара",
    "zzzz-no-such-title-987654",
  ];
  for (let repeat = 0; repeat < 3; repeat++)
    for (const query of searches) {
      const start = performance.now();
      const response = await request.get(
        `/api/books?q=${encodeURIComponent(query)}&pageSize=24&page=1`,
      );
      expect(response.ok()).toBe(true);
      const body = await response.json();
      expect(body.data.length).toBeLessThanOrEqual(24);
      expect(Number.isInteger(body.pagination.total)).toBe(true);
      durations.push(performance.now() - start);
    }
  durations.sort((a, b) => a - b);
  console.log(
    "CATALOG_PERFORMANCE",
    JSON.stringify({
      counts: counts.map((c) =>
        Object.fromEntries(Object.entries(c).map(([k, v]) => [k, String(v)])),
      ),
      requestCount: durations.length,
      medianMs: Math.round(durations[Math.floor(durations.length / 2)]),
      p95Ms: Math.round(durations[Math.ceil(durations.length * 0.95) - 1]),
      maxMs: Math.round(durations.at(-1)!),
      testRunnerRssBytes: process.memoryUsage().rss,
      environment:
        "local Next server; runner RSS is not server peak memory; server mode recorded in test report",
    }),
  );
});
