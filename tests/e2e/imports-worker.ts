import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execute = promisify(execFile);

/** Real, bounded CLI invocation; never replaces the production import service. */
export async function invokeImportWorker(jobId: string, batchSize = 1) {
  return execute(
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
}
