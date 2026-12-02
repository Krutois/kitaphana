import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dependencies = vi.hoisted(() => ({
  findJob: vi.fn(),
  disconnect: vi.fn(),
  countBooks: vi.fn(),
  createJob: vi.fn(),
  runBatch: vi.fn(),
  loadManifest: vi.fn(),
  verifiedIds: vi.fn(),
}));
vi.mock("../../src/lib/db", () => ({
  db: {
    importJob: { findUniqueOrThrow: dependencies.findJob },
    book: { count: dependencies.countBooks },
    $disconnect: dependencies.disconnect,
  },
}));
vi.mock("../../src/lib/imports/service", () => ({
  createImportJob: dependencies.createJob,
  runImportBatch: dependencies.runBatch,
  publicJob: (job: unknown) => job,
}));
vi.mock("../../src/lib/catalog", () => ({
  verifiedFullBookIds: dependencies.verifiedIds,
}));
vi.mock("../../src/lib/imports/manifest", async (original) => ({
  ...(await original<typeof import("../../src/lib/imports/manifest")>()),
  loadManifest: dependencies.loadManifest,
}));

const job = {
  id: "15963a6e-971d-4b84-b861-a9295dff557f",
  provider: "KAZAKH_VERIFIED",
  mode: "APPROVED_CONTENT",
  requestedLimit: 50,
  total: 50,
  manifestChecksum: "pinned-sha256",
  manifestPath: "data/sources/snapshots/pinned.json",
  status: "COMPLETED",
};
const originalArgv = process.argv;
const originalExitCode = process.exitCode;

async function execute(...flags: string[]) {
  process.argv = ["node", "scripts/run-verified-import.ts", ...flags];
  await import("../../scripts/run-verified-import");
  await vi.waitFor(() =>
    expect(dependencies.disconnect).toHaveBeenCalledOnce(),
  );
}

describe("verified import CLI durable resume", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();
    process.exitCode = undefined;
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    dependencies.findJob.mockResolvedValue(job);
    dependencies.loadManifest.mockResolvedValue({
      checksum: job.manifestChecksum,
    });
    dependencies.disconnect.mockResolvedValue(undefined);
  });
  afterEach(() => {
    process.argv = originalArgv;
    process.exitCode = originalExitCode;
  });

  it("reuses a completed pinned job without creating or processing another job", async () => {
    await execute("--job-id", job.id);
    expect(dependencies.loadManifest).toHaveBeenCalledWith(
      job.provider,
      job.manifestPath,
    );
    expect(dependencies.createJob).not.toHaveBeenCalled();
    expect(dependencies.runBatch).not.toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();
  });

  it("rejects a missing resume ID before creating a new default import", async () => {
    await execute("--job-id");
    expect(process.exitCode).toBe(1);
    expect(dependencies.createJob).not.toHaveBeenCalled();
    expect(dependencies.runBatch).not.toHaveBeenCalled();
  });

  it.each([
    ["--job-id", "--batch-size", "10"],
    ["--job-id", job.id, "--job-id", job.id],
    ["--job", job.id],
    ["unexpected-positional-argument"],
  ])(
    "rejects malformed CLI arguments %j before creating or processing a job",
    async (...flags) => {
      await execute(...flags);
      expect(process.exitCode).toBe(1);
      expect(dependencies.createJob).not.toHaveBeenCalled();
      expect(dependencies.runBatch).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["--provider", "GUTENBERG"],
    ["--mode", "METADATA"],
    ["--limit", "49"],
    ["--batch-size", "26"],
    ["--batch-size", "0"],
    ["--batch-size", "1.5"],
  ])(
    "rejects conflicting or invalid %s=%s before processing",
    async (flag, value) => {
      await execute("--job-id", job.id, flag, value);
      expect(process.exitCode).toBe(1);
      expect(dependencies.createJob).not.toHaveBeenCalled();
      expect(dependencies.runBatch).not.toHaveBeenCalled();
    },
  );

  it("rejects a changed manifest even when resuming an already completed job", async () => {
    dependencies.loadManifest.mockResolvedValue({
      checksum: "different-bytes",
    });
    await execute("--job-id", job.id, "--manifest", "replacement.json");
    expect(dependencies.loadManifest).toHaveBeenCalledWith(
      job.provider,
      "replacement.json",
    );
    expect(process.exitCode).toBe(1);
    expect(dependencies.createJob).not.toHaveBeenCalled();
    expect(dependencies.runBatch).not.toHaveBeenCalled();
  });

  it.each(["PAUSED", "FAILED", "PARTIAL"])(
    "does not silently reactivate a %s job",
    async (status) => {
      dependencies.findJob.mockResolvedValue({ ...job, status });
      await execute("--job-id", job.id);
      expect(process.exitCode).toBe(1);
      expect(dependencies.createJob).not.toHaveBeenCalled();
      expect(dependencies.runBatch).not.toHaveBeenCalled();
    },
  );

  it("continues the same job at the requested batch size and reports only browser-verified books", async () => {
    dependencies.findJob
      .mockResolvedValueOnce({ ...job, status: "RUNNING" })
      .mockResolvedValueOnce({ ...job, status: "RUNNING" })
      .mockResolvedValueOnce(job);
    dependencies.runBatch.mockResolvedValue({ processed: 10, jobId: job.id });
    dependencies.verifiedIds.mockResolvedValue([
      "verified-book-a",
      "verified-book-b",
    ]);
    dependencies.countBooks.mockResolvedValue(1);
    await execute("--job-id", job.id, "--batch-size", "10");
    expect(dependencies.createJob).not.toHaveBeenCalled();
    expect(dependencies.runBatch).toHaveBeenCalledExactlyOnceWith({
      batchSize: 10,
      jobId: job.id,
    });
    expect(dependencies.countBooks).toHaveBeenCalledWith({
      where: {
        id: { in: ["verified-book-a", "verified-book-b"] },
        languageCode: "kk",
      },
    });
    const checkpoint = vi
      .mocked(console.log)
      .mock.calls.filter(
        ([value]) => typeof value === "string" && value.startsWith("{"),
      )
      .map(([value]) => JSON.parse(String(value)))
      .find((value) => value.checkpoint === job.id);
    expect(checkpoint).toMatchObject({
      fullyReadableBooks: 2,
      kazakhFullyReadableBooks: 1,
    });
    expect(process.exitCode).toBeUndefined();
  });
});
