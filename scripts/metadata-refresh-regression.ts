import "dotenv/config";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { Prisma } from "@prisma/client";
import { db } from "../src/lib/db";
import {
  loadManifest,
  canonicalBookIdentity,
} from "../src/lib/imports/manifest";
import { upsertImportRecord } from "../src/lib/imports/service";

function canonical(value: unknown): string {
  const sorted = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(sorted);
    if (item !== null && typeof item === "object")
      return Object.fromEntries(
        Object.entries(item)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, entry]) => [key, sorted(entry)]),
      );
    return item;
  };
  return JSON.stringify(sorted(JSON.parse(JSON.stringify(value))));
}
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert(
    ["localhost", "127.0.0.1", "::1"].includes(url.hostname),
    "Rollback regression is local-only",
  );
  const { manifest } = await loadManifest(
    "GUTENBERG",
    "data/sources/snapshots/full-books/se-batch-b-fc605da4a5301a5581c6211483ec9ce0585214b110fedba8ec3ea61a446abfa3.json",
  );
  const record = manifest.records.find((item) => item.externalId === "1400")!;
  const sourceKey = {
    provider: manifest.provider,
    externalId: record.externalId,
  };
  const source = await db.bookSource.findUniqueOrThrow({
    where: { provider_externalId: sourceKey },
    include: { book: true },
  });
  const initial = source.rawMetadata as Prisma.JsonObject;
  assert(
    (initial.fullBookValidation as Prisma.JsonObject)?.status ===
      "FULLY_READABLE",
    "Select an actually browser-verified source",
  );
  assert(
    (initial.coverVerification as Prisma.JsonObject)?.status ===
      "VERIFIED_EDITION_COVER",
    "Select a source with an actual verified cover",
  );
  const counts = async () =>
    Promise.all([db.book.count(), db.bookSource.count(), db.bookFile.count()]);
  const beforeCounts = await counts();
  const completed: string[] = [];
  for (const scenario of [
    "existing-authorized-metadata",
    "existing-metadata-only-feed",
    "new-source-same-canonical-book",
    "new-metadata-only-edition",
  ] as const) {
    const rollback = `ROLLBACK-METADATA-${randomUUID()}`;
    try {
      await db.$transaction(
        async (tx) => {
          const readState = () =>
            tx.book.findUniqueOrThrow({
              where: { id: source.bookId },
              include: {
                files: { orderBy: { id: "asc" }, include: { rights: true } },
                rights: { orderBy: { id: "asc" } },
              },
            });
          const original = await readState();
          const originalSource = await tx.bookSource.findUniqueOrThrow({
            where: { id: source.id },
          });
          const incoming = structuredClone(record);
          incoming.sourceUrl = "https://www.gutenberg.org/ebooks/1400";
          incoming.rawMetadata = {
            bibliographicFixture: scenario,
            originalTitle: record.title,
          };
          if (scenario !== "existing-authorized-metadata") {
            incoming.rights = {
              ...incoming.rights,
              status: "METADATA_ONLY",
              notes:
                "Bibliographic feed only; not a revocation of another edition's rights.",
            };
            incoming.files = [];
          }
          if (scenario.startsWith("new-"))
            incoming.externalId = `metadata-refresh-${randomUUID()}`;
          if (scenario === "new-metadata-only-edition")
            incoming.canonicalKey = `rollback-only-edition-${randomUUID()}`;
          if (scenario === "new-source-same-canonical-book") {
            // Establish this branch's canonical lookup precondition only inside
            // the forced rollback; real historical import identities are kept.
            incoming.canonicalKey = `rollback-canonical-${randomUUID()}`;
            await tx.book.update({
              where: { id: source.bookId },
              data: { importIdentity: canonicalBookIdentity(incoming) },
            });
          }
          const result = await upsertImportRecord(
            manifest,
            incoming,
            "METADATA",
            undefined,
            tx,
          );
          const current = await readState();
          assert(
            canonical(current.files) === canonical(original.files),
            "Bibliographic refresh changed an existing file or file-rights assessment",
          );
          assert(
            current.coverUrl === original.coverUrl &&
              current.readingAvailability === original.readingAvailability,
            "Bibliographic refresh changed cover/readability",
          );
          const preservedSource = await tx.bookSource.findUniqueOrThrow({
            where: { id: source.id },
          });
          const raw = preservedSource.rawMetadata as Prisma.JsonObject;
          assert(
            canonical(raw.fullBookValidation) ===
              canonical(initial.fullBookValidation),
            "Reader proof was invalidated by metadata alone",
          );
          assert(
            canonical(raw.coverVerification) ===
              canonical(initial.coverVerification),
            "Cover provenance was removed by metadata alone",
          );
          assert(
            preservedSource.sourceUrl === originalSource.sourceUrl &&
              preservedSource.metadataLicense ===
                originalSource.metadataLicense &&
              preservedSource.metadataChecksum ===
                originalSource.metadataChecksum,
            "Edition provenance was overwritten",
          );
          for (const rights of original.rights)
            assert(
              canonical(
                current.rights.find((item) => item.id === rights.id),
              ) === canonical(rights),
              "Existing source rights were changed",
            );
          if (scenario.startsWith("existing-")) {
            assert(
              result.bookId === source.bookId && result.duplicate,
              "Existing metadata refresh changed book identity",
            );
            const refresh = raw.bibliographicRefresh as Prisma.JsonObject;
            assert(
              refresh.sourceUrl === incoming.sourceUrl &&
                (refresh.rawMetadata as Prisma.JsonObject)
                  .bibliographicFixture === scenario,
              "Fresh bibliographic evidence was not recorded separately",
            );
          } else if (scenario === "new-source-same-canonical-book") {
            assert(
              result.bookId === source.bookId,
              "New source did not preserve existing canonical book",
            );
          } else {
            const created = await tx.book.findUniqueOrThrow({
              where: { id: result.bookId },
              include: { files: true },
            });
            assert(
              created.id !== source.bookId &&
                created.readingAvailability === "METADATA_ONLY" &&
                created.files.length === 0,
              "Metadata-only import authorized a reading file",
            );
          }
          completed.push(scenario);
          throw new Error(rollback);
        },
        { timeout: 30000 },
      );
    } catch (error) {
      if (!(error instanceof Error) || error.message !== rollback) throw error;
    }
  }
  assert(
    canonical(await counts()) === canonical(beforeCounts),
    "Rollback fixture leaked book/source/file records",
  );
  const after = await db.bookSource.findUniqueOrThrow({
    where: { id: source.id },
  });
  assert(
    canonical(after.rawMetadata) === canonical(initial),
    "Committed source metadata changed during rollback regression",
  );
  const report = {
    checkedAt: new Date().toISOString(),
    result: "PASS",
    cases: completed,
    actualSource: {
      provider: manifest.provider,
      externalId: record.externalId,
      title: record.title,
    },
    actualUpsertSavePath: true,
    forcedRollback: true,
    booksSourcesAndFilesUnchanged: true,
    sourceEditionPreserved: true,
    sourceAndFileRightsPreserved: true,
    coverAndReaderProofPreserved: true,
    newMetadataEditionRemainsUnreadable: true,
  };
  await writeFile(
    "docs/METADATA_REFRESH_VERIFICATION.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report));
}
main()
  .catch((error) => {
    console.error(
      error instanceof Error ? error.message : "Metadata regression failed",
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
