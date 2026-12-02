import "dotenv/config";
import { db } from "../src/lib/db";
import {
  providerSchema,
  modeSchema,
  loadManifest,
} from "../src/lib/imports/manifest";
import { verifiedFullBookIds } from "../src/lib/catalog";
import {
  createImportJob,
  runImportBatch,
  publicJob,
} from "../src/lib/imports/service";
const flags = process.argv.slice(2);
const allowedFlags = new Set([
  "--job-id",
  "--provider",
  "--mode",
  "--limit",
  "--manifest",
  "--batch-size",
]);
const option = (key: string, fallback: string) =>
  flags.includes(key) ? flags[flags.indexOf(key) + 1] : fallback;
async function main() {
  const seen = new Set<string>();
  for (let index = 0; index < flags.length; index += 2) {
    const key = flags[index];
    if (!allowedFlags.has(key) || seen.has(key))
      throw new Error(`Unknown or repeated option: ${key}`);
    seen.add(key);
    if (!flags[index + 1] || flags[index + 1].startsWith("--"))
      throw new Error(`Missing value for ${key}`);
  }
  const jobId = option("--job-id", "");
  const existing = jobId
    ? await db.importJob.findUniqueOrThrow({ where: { id: jobId } })
    : null;
  const provider = providerSchema.parse(
    option("--provider", existing?.provider ?? "GUTENBERG"),
  );
  const mode = modeSchema.parse(
    option("--mode", existing?.mode ?? "APPROVED_CONTENT"),
  );
  const limit = Number(option("--limit", "6"));
  const manifestPath = option("--manifest", "") || undefined;
  const batchSize = Number(option("--batch-size", "10"));
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 25)
    throw new Error("--batch-size must be an integer from 1 to 25.");
  if (existing) {
    if (existing.provider !== provider || existing.mode !== mode)
      throw new Error("Resume provider/mode must match the existing job.");
    if (flags.includes("--limit") && existing.requestedLimit !== limit)
      throw new Error("Resume limit must match the existing job.");
    const pinned = await loadManifest(
      provider,
      manifestPath ?? existing.manifestPath,
    );
    if (pinned.checksum !== existing.manifestChecksum)
      throw new Error(
        "Resume manifest checksum differs from the pinned job snapshot.",
      );
  }
  const job =
    existing ??
    (await createImportJob(provider, mode, limit, undefined, manifestPath));
  console.log(
    existing ? "Continuing verified import job" : "Created verified import job",
    job.id,
    provider,
    mode,
    job.total,
  );
  console.log(
    `Resume command: npm run import:run -- --job-id ${job.id} --batch-size ${batchSize}`,
  );
  for (let n = 0; n < 1100; n++) {
    const current = await db.importJob.findUniqueOrThrow({
      where: { id: job.id },
    });
    if (current.status === "PAUSED")
      throw new Error(`Job ${job.id} is paused; resume it before continuing.`);
    if (["COMPLETED", "PARTIAL", "FAILED"].includes(current.status)) {
      console.log(JSON.stringify(publicJob(current)));
      if (current.status !== "COMPLETED") process.exitCode = 1;
      return;
    }
    const result = await runImportBatch({ batchSize, jobId: job.id });
    console.log(JSON.stringify(result));
    if (result.processed) {
      const ids = await verifiedFullBookIds();
      const kazakhFullyReadableBooks = ids.length
        ? await db.book.count({
            where: { id: { in: ids }, languageCode: "kk" },
          })
        : 0;
      console.log(
        JSON.stringify({
          checkpoint: job.id,
          fullyReadableBooks: ids.length,
          kazakhFullyReadableBooks,
          definition:
            "Exact authorized files with source and browser verification; newly imported files remain uncounted until reader verification.",
        }),
      );
    }
    if ("error" in result && result.error)
      throw new Error(
        `Worker stopped with ${result.error}; resume this job after resolving its recorded error.`,
      );
    if (!result.processed && !result.jobId)
      throw new Error(
        "Job is leased by another worker; resume using import:worker.",
      );
  }
  throw new Error("Bounded import loop limit exceeded.");
}
main()
  .catch((error) => {
    console.error(
      "Verified import failed",
      error instanceof Error ? error.message : "unknown",
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
