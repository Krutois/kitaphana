import "dotenv/config";
import { readFile } from "node:fs/promises";
import { db } from "../src/lib/db";
import { createImportJob, runImportBatch } from "../src/lib/imports/service";
import { loadManifest } from "../src/lib/imports/manifest";

async function main() {
  const stagePath = process.argv[2];
  if (!stagePath)
    throw new Error(
      "Usage: tsx scripts/import-stage.ts data/sources/snapshots/.../stage-5000.json",
    );
  const stage = JSON.parse(await readFile(stagePath, "utf8")) as {
    target: number;
    shards: { path: string; checksum: string; records: number }[];
  };
  if (![5000, 20000, 50000].includes(stage.target))
    throw new Error("Invalid stage target");
  const previous =
    stage.target === 5000 ? 500 : stage.target === 20000 ? 5000 : 20000;
  const count = await db.bookSource.count({ where: { provider: "GUTENBERG" } });
  if (count < previous)
    throw new Error(
      `Previous checkpoint requires ${previous} verified PG source records; actual ${count}`,
    );
  for (const shard of stage.shards) {
    const loaded = await loadManifest("GUTENBERG", shard.path);
    if (
      loaded.checksum !== shard.checksum ||
      loaded.manifest.records.length !== shard.records
    )
      throw new Error("Stage snapshot integrity failure");
    let job = await db.importJob.findFirst({
      where: {
        provider: "GUTENBERG",
        mode: "METADATA",
        manifestChecksum: loaded.checksum,
        requestedLimit: shard.records,
        total: shard.records,
      },
      orderBy: { createdAt: "desc" },
    });
    if (!job)
      job = await createImportJob(
        "GUTENBERG",
        "METADATA",
        shard.records,
        undefined,
        shard.path,
      );
    console.log(JSON.stringify({ checkpoint: job.id, snapshot: shard.path }));
    for (;;) {
      const current = await db.importJob.findUniqueOrThrow({
        where: { id: job.id },
      });
      if (current.status === "COMPLETED") break;
      if (["FAILED", "PARTIAL", "PAUSED"].includes(current.status))
        throw new Error(
          `Checkpoint ${job.id} ${current.status}; resolve and resume before next stage`,
        );
      const result = await runImportBatch({ batchSize: 25, jobId: job.id });
      if (("error" in result && result.error) || !result.processed)
        throw new Error(
          `Worker stopped at ${job.id}; another worker may own its lease`,
        );
      console.log(JSON.stringify(result));
    }
  }
  const actual = await db.bookSource.count({
    where: { provider: "GUTENBERG" },
  });
  if (actual < stage.target)
    throw new Error(`Target not reached: ${actual}/${stage.target}`);
  console.log(
    JSON.stringify({
      target: stage.target,
      sourceRecords: actual,
      verifiedAt: new Date().toISOString(),
    }),
  );
}
main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : "Stage failed");
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
