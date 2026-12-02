import "dotenv/config";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (!["127.0.0.1", "localhost", "::1"].includes(url.hostname))
    throw new Error(
      "Rollback regression is restricted to the local QA database.",
    );
  if (!process.argv.includes("--child")) {
    url.searchParams.set("connection_limit", "2");
    url.searchParams.set("pool_timeout", "4");
    const result = await promisify(execFile)(
      process.execPath,
      ["--import", "tsx", fileURLToPath(import.meta.url), "--child"],
      {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: url.toString() },
        timeout: 120000,
        maxBuffer: 1024 * 1024,
      },
    );
    process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    return;
  }
  const [{ db }, { loadManifest }, { upsertImportRecord }] = await Promise.all([
    import("../src/lib/db"),
    import("../src/lib/imports/manifest"),
    import("../src/lib/imports/service"),
  ]);
  try {
    const { manifest } = await loadManifest(
      "KAZAKH_VERIFIED",
      "data/sources/snapshots/kazakh-reading/b8d7d1ae3a8b3150dedf58abee8928883e152659e3fc25a3c4ce1d3c7b011a4f.json",
    );
    const original = manifest.records.find(
      (record) => record.authors[0].name === "Абай Құнанбайұлы",
    )!;
    const before = await db.bookSource.findFirstOrThrow({
      where: {
        rawMetadata: {
          path: ["poetryCollection", "authorName"],
          equals: "Абай Құнанбайұлы",
        },
      },
    });
    const filesBefore = await db.bookFile.count({
      where: { bookId: before.bookId },
    });
    const marker = `ROLLBACK-ONLY-${randomUUID()}`;
    let savePaths = 0;
    async function run(number: number) {
      try {
        await db.$transaction(
          async (tx) => {
            const record = {
              ...original,
              rawMetadata: {
                ...(original.rawMetadata as Record<string, unknown>),
                poetryPoolRollbackFixture: `${marker}-${number}`,
              },
            };
            const selected = {
              ...manifest,
              records: manifest.records.map((candidate) =>
                candidate.externalId === record.externalId ? record : candidate,
              ),
            };
            const result = await upsertImportRecord(
              selected,
              record,
              "APPROVED_CONTENT",
              undefined,
              tx,
            );
            if (result.bookId !== before.bookId)
              throw new Error("Unexpected collection identity");
            const updated = await tx.bookSource.findUniqueOrThrow({
              where: { id: before.id },
            });
            if (
              !JSON.stringify(updated.rawMetadata).includes(
                `${marker}-${number}`,
              )
            )
              throw new Error("The real save path was not exercised");
            savePaths++;
            throw new Error(marker);
          },
          { maxWait: 10000, timeout: 60000 },
        );
      } catch (error) {
        if (!(error instanceof Error) || error.message !== marker) throw error;
      }
    }
    await Promise.all([run(1), run(2)]);
    const after = await db.bookSource.findUniqueOrThrow({
      where: { id: before.id },
    });
    const filesAfter = await db.bookFile.count({
      where: { bookId: before.bookId },
    });
    if (
      savePaths !== 2 ||
      filesAfter !== filesBefore ||
      JSON.stringify(after.rawMetadata).includes(marker)
    )
      throw new Error("Rollback did not preserve collection state");
    const beforeProof = (before.rawMetadata as Record<string, unknown>)
      .fullBookValidation as Record<string, unknown> | undefined;
    const afterProof = (after.rawMetadata as Record<string, unknown>)
      .fullBookValidation as Record<string, unknown> | undefined;
    if (
      beforeProof?.status === "FULLY_READABLE" &&
      afterProof?.status !== "FULLY_READABLE"
    )
      throw new Error("Accepted reader proof was lost");
    const report = {
      checkedAt: new Date().toISOString(),
      result: "PASS",
      poolConnectionLimit: 2,
      poolTimeoutSeconds: 4,
      concurrentImports: 2,
      actualSavePathsExercised: savePaths,
      forcedRollback: true,
      testMarkersPersisted: false,
      filesBefore,
      filesAfter,
      acceptedProofPreserved: true,
    };
    await writeFile(
      "docs/POETRY_POOL_VERIFICATION.json",
      JSON.stringify(report, null, 2) + "\n",
    );
    console.log(JSON.stringify(report));
  } finally {
    await db.$disconnect();
  }
}
main().catch((error) => {
  console.error(
    error instanceof Error ? error.message : "Pool regression failed",
  );
  process.exitCode = 1;
});
