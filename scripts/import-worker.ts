import "dotenv/config";
import { db } from "../src/lib/db";
import { runImportBatch } from "../src/lib/imports/service";
import { uuid } from "../src/lib/validation";
const flags = process.argv.slice(2);
const watch = flags.includes("--watch");
const batchFlag = flags.indexOf("--batch-size");
const batchSize = batchFlag >= 0 ? Number(flags[batchFlag + 1]) : 25;
const jobFlag = flags.indexOf("--job");
const jobId = jobFlag >= 0 ? uuid.parse(flags[jobFlag + 1]) : undefined;
if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 25)
  throw new Error("Batch size must be 1..25.");
let stop = false;
process.on("SIGINT", () => {
  stop = true;
});
process.on("SIGTERM", () => {
  stop = true;
});
async function main() {
  do {
    const result = await runImportBatch({ batchSize, jobId });
    if (result.jobId) console.log(JSON.stringify(result));
    if (!watch) break;
    if (!result.processed)
      await new Promise((resolve) => setTimeout(resolve, 2000));
  } while (!stop);
}
main()
  .catch((error) => {
    console.error("Import worker failed", {
      name: error instanceof Error ? error.name : "Unknown",
    });
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
