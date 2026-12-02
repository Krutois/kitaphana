import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import type { ImportJob } from "@prisma/client";

const dependencies = vi.hoisted(() => ({
  readCachedContent: vi.fn(),
  storeFile: vi.fn(),
  transaction: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: { $transaction: dependencies.transaction } }));
vi.mock("@/lib/storage", () => ({ storeFile: dependencies.storeFile }));
vi.mock("@/lib/imports/manifest", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/imports/manifest")>()),
  readCachedContent: dependencies.readCachedContent,
}));

import { publicJob, upsertImportRecord } from "@/lib/imports/service";
import { manifestSchema, recordSchema } from "@/lib/imports/manifest";
import { approvedRecord, metadataManifest } from "./fixtures";

describe("import service validation before persistence (isolated test dependencies)", () => {
  beforeEach(() => {
    dependencies.readCachedContent.mockResolvedValue(
      Buffer.from("QA fixture bytes; not a real book"),
    );
    dependencies.storeFile.mockResolvedValue(undefined);
    dependencies.transaction.mockRejectedValue(
      new Error("TEST_DATABASE_SENTINEL"),
    );
  });

  it("rejects source bytes with a mismatched verified checksum before storage or database writes", async () => {
    const record = recordSchema.parse(approvedRecord());
    await expect(
      upsertImportRecord(
        manifestSchema.parse(metadataManifest()),
        record,
        "APPROVED_CONTENT",
      ),
    ).rejects.toMatchObject({ code: "CHECKSUM_MISMATCH", status: 400 });
    expect(dependencies.storeFile).not.toHaveBeenCalled();
    expect(dependencies.transaction).not.toHaveBeenCalled();
  });

  it("does not treat an unapproved assessment as a full-text permission even if called directly", async () => {
    const record = recordSchema.parse(approvedRecord());
    record.rights.status = "METADATA_ONLY";
    await expect(
      upsertImportRecord(
        manifestSchema.parse(metadataManifest()),
        record,
        "APPROVED_CONTENT",
      ),
    ).rejects.toMatchObject({ code: "RIGHTS_UNVERIFIED", status: 403 });
    expect(dependencies.readCachedContent).not.toHaveBeenCalled();
    expect(dependencies.transaction).not.toHaveBeenCalled();
  });

  it("rejects matching-digest bytes that are not a real PDF before storing them", async () => {
    const bytes = Buffer.from("QA fixture pretending to be a PDF");
    dependencies.readCachedContent.mockResolvedValue(bytes);
    const fixture = approvedRecord();
    const record = recordSchema.parse({
      ...fixture,
      files: [
        {
          ...fixture.files[0],
          format: "PDF",
          mimeType: "application/pdf",
          contentFile: "gutenberg/qa-fixture.pdf",
          sha256: createHash("sha256").update(bytes).digest("hex"),
        },
      ],
    });
    await expect(
      upsertImportRecord(
        manifestSchema.parse(metadataManifest()),
        record,
        "APPROVED_CONTENT",
      ),
    ).rejects.toMatchObject({ code: "INVALID_PDF", status: 400 });
    expect(dependencies.storeFile).not.toHaveBeenCalled();
    expect(dependencies.transaction).not.toHaveBeenCalled();
  });

  it("never reads or stores approved full-text bytes in metadata-only import mode", async () => {
    await expect(
      upsertImportRecord(
        manifestSchema.parse(metadataManifest()),
        recordSchema.parse(approvedRecord()),
        "METADATA",
      ),
    ).rejects.toThrow("TEST_DATABASE_SENTINEL");
    expect(dependencies.transaction).toHaveBeenCalledTimes(1);
    expect(dependencies.readCachedContent).not.toHaveBeenCalled();
    expect(dependencies.storeFile).not.toHaveBeenCalled();
  });

  it("does not expose worker tokens, private snapshot paths or pinned checksums in admin job responses", () => {
    const fixture = {
      id: "qa-job-fixture",
      workerToken: "qa-token-not-a-real-secret",
      manifestPath: "qa/private-snapshot.json",
      manifestChecksum: "f".repeat(64),
    } as ImportJob;
    expect(publicJob(fixture)).toEqual({ id: "qa-job-fixture" });
  });
});
