import { expect, test } from "@playwright/test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import {
  createFixtureUser,
  deleteFixtureUser,
  mutationHeaders,
  qaDatabase,
  testBaseURL,
} from "./fixtures";

const execute = promisify(execFile);
const jobs = new Set<string>();
const users = new Set<string>();

async function runWorker(jobId: string, batchSize = 1) {
  const result = await execute(
    process.execPath,
    [
      "--import",
      "tsx",
      "scripts/import-worker.ts",
      "--job",
      jobId,
      "--once",
      "--batch-size",
      String(batchSize),
    ],
    {
      cwd: process.cwd(),
      env: process.env,
      timeout: 90_000,
      maxBuffer: 1024 * 1024,
    },
  );
  expect(result.stderr).not.toMatch(/Import worker failed/);
  return result.stdout;
}

test.beforeAll(async () => {
  // This suite owns its jobs and intentionally invokes the real worker itself.
  // The lead must pause the background worker and finish source acquisition first.
  const unfinished = await qaDatabase.importJob.count({
    where: { status: { in: ["PENDING", "RUNNING"] } },
  });
  expect(
    unfinished,
    "Finish existing import jobs and pause the watch worker before this scoped QA suite",
  ).toBe(0);
});

test.afterEach(async () => {
  if (jobs.size)
    await qaDatabase.importJob.deleteMany({ where: { id: { in: [...jobs] } } });
  jobs.clear();
  for (const id of users) await deleteFixtureUser(id);
  users.clear();
});
test.afterAll(async () => {
  await qaDatabase.$disconnect();
});

test("imports are restricted to ADMIN and reject untrusted requests", async ({
  request,
  playwright,
}) => {
  expect((await request.get("/api/admin/imports")).status()).toBe(401);
  const user = await createFixtureUser(request);
  users.add(user.id);
  expect((await request.get("/api/admin/imports")).status()).toBe(403);
  const editor = await playwright.request.newContext({ baseURL: testBaseURL });
  try {
    const identity = await createFixtureUser(editor, "EDITOR");
    users.add(identity.id);
    expect((await editor.get("/api/admin/imports")).status()).toBe(403);
  } finally {
    await editor.dispose();
  }
  const admin = await createFixtureUser(request, "ADMIN");
  users.add(admin.id);
  const invalidOrigins: Record<string, string>[] = [
    {},
    { Origin: "https://attacker.example" },
  ];
  for (const headers of invalidOrigins) {
    expect(
      (
        await request.post("/api/admin/imports", {
          headers,
          data: { provider: "GUTENBERG", mode: "METADATA", limit: 1 },
        })
      ).status(),
    ).toBe(403);
  }
  for (const payload of [
    { provider: "https://attacker.example/books", limit: 1 },
    { provider: "GUTENBERG", mode: "METADATA", limit: 1001 },
    { provider: "GUTENBERG", mode: "METADATA", limit: 0 },
    {
      provider: "GUTENBERG",
      mode: "METADATA",
      limit: 1,
      url: "https://attacker.example",
    },
  ]) {
    expect(
      (
        await request.post("/api/admin/imports", {
          headers: mutationHeaders,
          data: payload,
        })
      ).status(),
    ).toBe(400);
  }
});

test("real import batches pause, resume and deduplicate verified source records", async ({
  request,
}) => {
  test.setTimeout(180_000);
  const admin = await createFixtureUser(request, "ADMIN");
  users.add(admin.id);
  const listing = await request.get("/api/admin/imports");
  expect(listing.ok()).toBeTruthy();
  const sources = (await listing.json()).sources;
  expect(sources).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ provider: "GUTENBERG", available: true }),
    ]),
  );
  const create = await request.post("/api/admin/imports", {
    headers: mutationHeaders,
    data: { provider: "GUTENBERG", mode: "APPROVED_CONTENT", limit: 2 },
  });
  expect(create.status(), await create.text()).toBe(201);
  const job = (await create.json()).data;
  jobs.add(job.id);
  expect(job).toMatchObject({ status: "PENDING", total: 2, processedCount: 0 });
  expect(JSON.stringify(job)).not.toMatch(
    /workerToken|manifestPath|manifestChecksum/,
  );
  const booksBefore = await qaDatabase.book.count();
  const filesBefore = await qaDatabase.bookFile.count();
  await runWorker(job.id);
  let detail = (
    await (await request.get(`/api/admin/imports/${job.id}`)).json()
  ).data;
  expect(detail.job).toMatchObject({
    status: "PENDING",
    processedCount: 1,
    failureCount: 0,
  });
  expect(
    detail.items.filter(
      (item: { status: string }) => item.status === "PENDING",
    ),
  ).toHaveLength(1);
  await runWorker(job.id);
  detail = (await (await request.get(`/api/admin/imports/${job.id}`)).json())
    .data;
  expect(detail.job).toMatchObject({
    status: "COMPLETED",
    processedCount: 2,
    duplicateCount: 2,
    successCount: 0,
    failureCount: 0,
  });
  expect(
    detail.items.every(
      (item: { status: string; attempts: number }) =>
        item.status === "DUPLICATE" && item.attempts === 1,
    ),
  ).toBe(true);
  expect(await qaDatabase.book.count()).toBe(booksBefore);
  expect(await qaDatabase.bookFile.count()).toBe(filesBefore);
  for (const item of detail.items) {
    const source = await qaDatabase.bookSource.findUniqueOrThrow({
      where: {
        provider_externalId: {
          provider: "GUTENBERG",
          externalId: item.externalId,
        },
      },
    });
    const book = await qaDatabase.book.findUniqueOrThrow({
      where: { id: source.bookId },
    });
    const publicDetail = await request.get(`/api/books/${book.slug}`);
    expect(publicDetail.ok()).toBeTruthy();
    const body = await publicDetail.json();
    expect(body.data.sources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          provider: "GUTENBERG",
          externalId: item.externalId,
          sourceUrl: source.sourceUrl,
        }),
      ]),
    );
    expect(body.data.files.length).toBeGreaterThan(0);
    expect(JSON.stringify(body)).not.toMatch(
      /storageKey|workerToken|contentFile/,
    );
  }
});

test("persisted pause fences an owned lease and CLI makes no progress until explicit resume", async ({
  request,
}) => {
  test.setTimeout(180_000);
  const admin = await createFixtureUser(request, "ADMIN");
  users.add(admin.id);
  const created = await request.post("/api/admin/imports", {
    headers: mutationHeaders,
    data: { provider: "GUTENBERG", mode: "METADATA", limit: 2 },
  });
  expect(created.status()).toBe(201);
  const job = (await created.json()).data;
  jobs.add(job.id);
  await runWorker(job.id);
  const pending = await qaDatabase.importItem.findFirstOrThrow({
    where: { jobId: job.id, status: "PENDING" },
  });
  // Emulate an acquired live lease on this test-owned job, without mutating book data.
  const oldToken = randomUUID();
  await qaDatabase.importJob.update({
    where: { id: job.id },
    data: {
      status: "RUNNING",
      workerToken: oldToken,
      leaseUntil: new Date(Date.now() + 60_000),
    },
  });
  await qaDatabase.importItem.update({
    where: { id: pending.id },
    data: { status: "PROCESSING" },
  });
  expect(
    (
      await request.post(`/api/admin/imports/${job.id}`, {
        data: { action: "PAUSE" },
      })
    ).status(),
  ).toBe(403);
  for (let i = 0; i < 2; i++)
    expect(
      (
        await request.post(`/api/admin/imports/${job.id}`, {
          headers: mutationHeaders,
          data: { action: "PAUSE" },
        })
      ).status(),
    ).toBe(200);
  const paused = await qaDatabase.importJob.findUniqueOrThrow({
    where: { id: job.id },
  });
  expect(paused.status).toBe("PAUSED");
  expect(paused.workerToken).not.toBe(oldToken);
  expect(paused.leaseUntil).toBeNull();
  expect(
    (
      await qaDatabase.importItem.findUniqueOrThrow({
        where: { id: pending.id },
      })
    ).status,
  ).toBe("PENDING");
  const itemsBefore = await qaDatabase.importItem.findMany({
    where: { jobId: job.id },
    orderBy: { id: "asc" },
  });
  await runWorker(job.id);
  expect(
    await qaDatabase.importItem.findMany({
      where: { jobId: job.id },
      orderBy: { id: "asc" },
    }),
  ).toEqual(itemsBefore);
  const stillPaused = await qaDatabase.importJob.findUniqueOrThrow({
    where: { id: job.id },
  });
  expect(stillPaused.status).toBe("PAUSED");
  expect(stillPaused.processedCount).toBe(paused.processedCount);
  for (let i = 0; i < 2; i++)
    expect(
      (
        await request.post(`/api/admin/imports/${job.id}`, {
          headers: mutationHeaders,
          data: { action: "RESUME" },
        })
      ).status(),
    ).toBe(200);
  await runWorker(job.id);
  expect(
    (await qaDatabase.importJob.findUniqueOrThrow({ where: { id: job.id } }))
      .status,
  ).toBe("COMPLETED");
  for (const action of ["PAUSE", "RESUME"])
    expect(
      (
        await request.post(`/api/admin/imports/${job.id}`, {
          headers: mutationHeaders,
          data: { action },
        })
      ).status(),
    ).toBe(409);
});

test("leases fence live work, recover abandoned items and retry only failed items", async ({
  request,
}) => {
  test.setTimeout(180_000);
  const admin = await createFixtureUser(request, "ADMIN");
  users.add(admin.id);
  const timezone = await qaDatabase.$queryRaw<
    Array<{ TimeZone: string }>
  >`SHOW TIME ZONE`;
  console.log(`IMPORT_QA_DATABASE_TIMEZONE ${timezone[0]?.TimeZone}`);
  const create = await request.post("/api/admin/imports", {
    headers: mutationHeaders,
    data: { provider: "GUTENBERG", mode: "METADATA", limit: 2 },
  });
  expect(create.status()).toBe(201);
  const job = (await create.json()).data;
  jobs.add(job.id);
  const items = await qaDatabase.importItem.findMany({
    where: { jobId: job.id },
    orderBy: { ordinal: "asc" },
  });
  await qaDatabase.importJob.update({
    where: { id: job.id },
    data: {
      status: "RUNNING",
      workerToken: randomUUID(),
      leaseUntil: new Date(Date.now() + 60_000),
    },
  });
  await qaDatabase.importItem.update({
    where: { id: items[0].id },
    data: { status: "PROCESSING" },
  });
  await runWorker(job.id);
  expect(
    (
      await qaDatabase.importItem.findUniqueOrThrow({
        where: { id: items[0].id },
      })
    ).status,
  ).toBe("PROCESSING");
  expect(
    (
      await request.post(`/api/admin/imports/${job.id}/retry`, {
        headers: mutationHeaders,
        data: {},
      })
    ).status(),
  ).toBe(409);
  await qaDatabase.importJob.update({
    where: { id: job.id },
    data: { leaseUntil: new Date(Date.now() - 1000) },
  });
  await runWorker(job.id);
  await runWorker(job.id);
  const completed = await qaDatabase.importJob.findUniqueOrThrow({
    where: { id: job.id },
  });
  expect(completed).toMatchObject({
    status: "COMPLETED",
    processedCount: 2,
    failureCount: 0,
  });
  const successful = await qaDatabase.importItem.findMany({
    where: { jobId: job.id },
    orderBy: { ordinal: "asc" },
  });
  await qaDatabase.importItem.update({
    where: { id: successful[1].id },
    data: {
      status: "FAILED",
      errorCode: "QA_INJECTED_RETRY_STATE",
      errorMessage: "Test-owned job item state; original manifest unchanged",
    },
  });
  await qaDatabase.importJob.update({
    where: { id: job.id },
    data: { status: "PARTIAL", failureCount: 1, duplicateCount: 1 },
  });
  const retried = await request.post(`/api/admin/imports/${job.id}/retry`, {
    headers: mutationHeaders,
    data: {},
  });
  expect(retried.ok(), await retried.text()).toBeTruthy();
  await runWorker(job.id);
  const finished = await qaDatabase.importJob.findUniqueOrThrow({
    where: { id: job.id },
  });
  expect(finished).toMatchObject({
    status: "COMPLETED",
    failureCount: 0,
    processedCount: 2,
  });
  expect(
    (
      await qaDatabase.importItem.findUniqueOrThrow({
        where: { id: successful[0].id },
      })
    ).attempts,
  ).toBe(successful[0].attempts);
  expect(
    (
      await qaDatabase.importItem.findUniqueOrThrow({
        where: { id: successful[1].id },
      })
    ).attempts,
  ).toBe(successful[1].attempts + 1);
});

test("a pinned source change fails durably instead of silently importing different data", async ({
  request,
}) => {
  test.setTimeout(120_000);
  const admin = await createFixtureUser(request, "ADMIN");
  users.add(admin.id);
  const create = await request.post("/api/admin/imports", {
    headers: mutationHeaders,
    data: { provider: "GUTENBERG", mode: "METADATA", limit: 1 },
  });
  expect(create.status()).toBe(201);
  const job = (await create.json()).data;
  jobs.add(job.id);
  await qaDatabase.importJob.update({
    where: { id: job.id },
    data: { manifestChecksum: "0".repeat(64) },
  });
  await runWorker(job.id);
  const failure = await qaDatabase.importJob.findUniqueOrThrow({
    where: { id: job.id },
  });
  expect(failure).toMatchObject({ status: "FAILED", processedCount: 0 });
  expect(failure.lastError).toMatch(/manifest changed/i);
  const retry = await request.post(`/api/admin/imports/${job.id}/retry`, {
    headers: mutationHeaders,
    data: {},
  });
  expect(retry.status()).toBe(409);
  expect((await retry.json()).error.code).toBe("MANIFEST_CHANGED");
});

test("revoking the actual imported file assessment immediately removes reading access", async ({
  request,
}) => {
  const source = await qaDatabase.bookSource.findUniqueOrThrow({
    where: { provider_externalId: { provider: "GUTENBERG", externalId: "11" } },
    include: { book: { include: { files: true } } },
  });
  const file = source.book.files.find((value) => value.format === "EPUB");
  expect(file).toBeTruthy();
  const original = await qaDatabase.bookRights.findUniqueOrThrow({
    where: { bookFileId: file!.id },
  });
  expect(original.status).toBe("AUTHORIZED");
  const user = await createFixtureUser(request);
  users.add(user.id);
  try {
    await qaDatabase.bookRights.update({
      where: { id: original.id },
      data: { status: "REVOKED" },
    });
    expect((await request.get(`/api/files/${file!.id}`)).status()).toBe(403);
    const detail = (
      await (await request.get(`/api/books/${source.book.slug}`)).json()
    ).data;
    expect(
      detail.files.some((value: { id: string }) => value.id === file!.id),
    ).toBe(false);
    if (detail.files.length === 0)
      expect(detail.readingAvailability).toBe("METADATA_ONLY");
  } finally {
    // Restore exactly the one field this test changed, using the original decision.
    await qaDatabase.bookRights.update({
      where: { id: original.id },
      data: { status: original.status },
    });
  }
  expect((await request.get(`/api/files/${file!.id}`)).ok()).toBeTruthy();
});
