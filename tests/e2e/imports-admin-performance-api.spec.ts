import { expect, test } from "@playwright/test";
import { createFixtureUser, deleteFixtureUser, qaDatabase } from "./fixtures";

test.afterAll(async () => {
  await qaDatabase.$disconnect();
});
test("real admin summary, storage counters and bounded job detail remain available", async ({
  request,
}) => {
  test.setTimeout(180_000);
  const user = await createFixtureUser(request, "ADMIN");
  try {
    const times: number[] = [];
    let latest:
      | {
          data: { id: string }[];
          summary: {
            total: number;
            readable: number;
            metadataOnly: number;
            storageBytes: number;
            formats: unknown[];
          };
        }
      | undefined;
    for (let repeat = 0; repeat < 3; repeat++) {
      const start = performance.now();
      const response = await request.get("/api/admin/imports");
      expect(response.status()).toBe(200);
      latest = await response.json();
      times.push(Math.round(performance.now() - start));
      expect(latest!.data.length).toBeLessThanOrEqual(50);
      expect(latest!.summary.total).toBeGreaterThanOrEqual(
        Number(process.env.IMPORT_EXPECTED_MIN ?? 500),
      );
      expect(latest!.summary.readable + latest!.summary.metadataOnly).toBe(
        latest!.summary.total,
      );
      expect(latest!.summary.storageBytes).toBeGreaterThan(0);
      expect(JSON.stringify(latest)).not.toMatch(
        /workerToken|manifestPath|manifestChecksum|storageKey|contentFile/,
      );
    }
    expect(latest!.data.length).toBeGreaterThan(0);
    const detailTimes: number[] = [];
    let itemTotal = 0;
    for (const page of [1, 2]) {
      const start = performance.now();
      const response = await request.get(
        `/api/admin/imports/${latest!.data[0].id}?page=${page}&pageSize=25`,
      );
      expect(response.status()).toBe(200);
      const detail = await response.json();
      detailTimes.push(Math.round(performance.now() - start));
      expect(detail.data.items.length).toBeLessThanOrEqual(25);
      expect(detail.pagination.page).toBe(page);
      itemTotal = detail.pagination.total;
      expect(detail.pagination.total).toBe(detail.data.job.total);
      expect(JSON.stringify(detail)).not.toMatch(
        /workerToken|manifestPath|manifestChecksum|storageKey|contentFile/,
      );
    }
    if (process.env.IMPORT_STABLE_COMPARE === "true") {
      const storage = await qaDatabase.bookFile.aggregate({
        _sum: { fileSize: true },
      });
      expect(latest!.summary.storageBytes).toBe(storage._sum.fileSize ?? 0);
      expect(latest!.summary.total).toBe(
        await qaDatabase.book.count({
          where: { visibility: "PUBLISHED", sampleContent: false },
        }),
      );
    }
    console.log(
      "ADMIN_MANAGER_PERFORMANCE",
      JSON.stringify({
        summaryMs: times,
        jobDetailMs: detailTimes,
        itemTotal,
        summary: latest!.summary,
        stableComparison: process.env.IMPORT_STABLE_COMPARE === "true",
      }),
    );
  } finally {
    await deleteFixtureUser(user.id);
  }
});
