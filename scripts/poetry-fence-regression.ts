import "dotenv/config";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { db } from "../src/lib/db";
import { loadManifest } from "../src/lib/imports/manifest";
import { upsertImportRecord } from "../src/lib/imports/service";
import { ApiError } from "../src/lib/security";

async function main() {
  const database = new URL(process.env.DATABASE_URL ?? "");
  if (!["127.0.0.1", "localhost", "::1"].includes(database.hostname))
    throw new Error(
      "Rollback regression is restricted to the local QA database.",
    );
  const loaded = await loadManifest(
    "KAZAKH_VERIFIED",
    "data/sources/snapshots/kazakh-reading/b8d7d1ae3a8b3150dedf58abee8928883e152659e3fc25a3c4ce1d3c7b011a4f.json",
  );
  const record = loaded.manifest.records.find(
    (candidate) => candidate.authors[0].name === "Абай Құнанбайұлы",
  )!;
  const source = await db.bookSource.findUniqueOrThrow({
    where: {
      provider_externalId: {
        provider: "KAZAKH_VERIFIED",
        externalId: record.externalId,
      },
    },
  });
  const collection = await db.bookSource.findFirstOrThrow({
    where: {
      rawMetadata: {
        path: ["poetryCollection", "authorName"],
        equals: "Абай Құнанбайұлы",
      },
    },
  });
  const before = JSON.stringify(collection.rawMetadata);
  const jobsBefore = await db.importJob.count();
  const cases = ["paused", "expired", "wrong-worker"] as const;
  const completed: string[] = [];
  for (const scenario of cases) {
    const marker = `ROLLBACK-FENCE-${randomUUID()}`;
    try {
      await db.$transaction(
        async (tx) => {
          const token = randomUUID();
          const job = await tx.importJob.create({
            data: {
              provider: "KAZAKH_VERIFIED",
              mode: "APPROVED_CONTENT",
              requestedLimit: 1,
              total: 1,
              manifestChecksum: "0".repeat(64),
              manifestPath: "rollback-only-fixture",
              status: scenario === "paused" ? "PAUSED" : "RUNNING",
              workerToken: token,
              leaseUntil: new Date(
                Date.now() + (scenario === "expired" ? -60000 : 60000),
              ),
            },
          });
          const versions = () =>
            tx.$queryRaw<
              { id: string; version: string; location: string }[]
            >`SELECT id, xmin::text AS version, ctid::text AS location FROM "BookSource" WHERE id IN (${source.id}::uuid, ${collection.id}::uuid) ORDER BY id`;
          const initialVersions = await versions();
          let rejected = false;
          try {
            await upsertImportRecord(
              loaded.manifest,
              record,
              "APPROVED_CONTENT",
              {
                jobId: job.id,
                workerToken: scenario === "wrong-worker" ? randomUUID() : token,
              },
              tx,
            );
          } catch (error) {
            if (
              !(error instanceof ApiError) ||
              error.code !== "IMPORT_LEASE_LOST"
            )
              throw error;
            rejected = true;
          }
          if (!rejected)
            throw new Error(
              `${scenario}: unchanged import bypassed its job fence`,
            );
          if (
            JSON.stringify(initialVersions) !== JSON.stringify(await versions())
          )
            throw new Error(
              `${scenario}: stale import wrote a legacy or collection row`,
            );
          completed.push(scenario);
          throw new Error(marker);
        },
        { timeout: 30000 },
      );
    } catch (error) {
      if (!(error instanceof Error) || error.message !== marker) throw error;
    }
  }
  const after = await db.bookSource.findUniqueOrThrow({
    where: { id: collection.id },
  });
  if (
    completed.length !== cases.length ||
    before !== JSON.stringify(after.rawMetadata) ||
    jobsBefore !== (await db.importJob.count())
  )
    throw new Error("Rollback did not preserve the original collection/jobs");
  const report = {
    checkedAt: new Date().toISOString(),
    result: "PASS",
    cases: completed,
    unchangedRealPoem: record.externalId,
    errors: "IMPORT_LEASE_LOST",
    rowVersionsUnchanged: true,
    forcedRollback: true,
    jobsPersisted: 0,
    collectionAndReaderProofPreserved: true,
  };
  await writeFile(
    "docs/POETRY_FENCE_VERIFICATION.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report));
}
main()
  .catch((error) => {
    console.error(
      error instanceof Error ? error.message : "Fence regression failed",
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
