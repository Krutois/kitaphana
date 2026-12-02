import "dotenv/config";
import { readdir, stat, writeFile, mkdir } from "node:fs/promises";
import { db } from "../src/lib/db";
import { loadManifest } from "../src/lib/imports/manifest";
import {
  isIndividualPoem,
  poetryIdentity,
  compilePoetryCollection,
} from "../src/lib/imports/poetry";
import { upsertImportRecord } from "../src/lib/imports/service";

const flags = process.argv.slice(2);
const option = (key: string) =>
  flags.includes(key) ? flags[flags.indexOf(key) + 1] : undefined;
async function main() {
  const apply = flags.includes("--apply");
  const backup = option("--backup");
  if (
    apply &&
    (!backup ||
      !(await stat(backup)).isDirectory() ||
      !(await readdir(backup)).length)
  )
    throw new Error(
      "An existing verified backup directory is required before applying grouping.",
    );
  const { manifest } = await loadManifest(
    "KAZAKH_VERIFIED",
    option("--manifest") ??
      "data/sources/snapshots/kazakh-reading/b8d7d1ae3a8b3150dedf58abee8928883e152659e3fc25a3c4ce1d3c7b011a4f.json",
  );
  const groups = new Map<string, typeof manifest.records>();
  for (const record of manifest.records.filter(isIndividualPoem)) {
    const { key } = poetryIdentity(manifest.provider, record);
    groups.set(key, [...(groups.get(key) ?? []), record]);
  }
  const results = [];
  for (const records of groups.values()) {
    if (records.length < 2) {
      results.push({
        author: records[0].authors[0].name,
        verifiedPoems: records.length,
        action: "LEGACY_HIDDEN_PENDING_MORE_POEMS",
        reason:
          "A single poem is not advertised as a published poetry collection.",
      });
      continue;
    }
    const prepared = await compilePoetryCollection(
      manifest,
      records,
      undefined,
    );
    const result = apply
      ? await upsertImportRecord(manifest, records[0], "APPROVED_CONTENT")
      : null;
    const book = result
      ? await db.book.findUniqueOrThrow({
          where: { id: result.bookId },
          select: { id: true, slug: true, title: true },
        })
      : null;
    results.push({
      author: records[0].authors[0].name,
      verifiedPoems: prepared.collection.verifiedPoemCount,
      collectionKey: prepared.collection.key,
      fileSha256: prepared.checksum,
      contentFile: prepared.record.files[0].contentFile,
      action: apply ? "APPLIED" : "PREPARED_ONLY",
      book,
    });
  }
  const report = {
    checkedAt: new Date().toISOString(),
    apply,
    backup: apply ? backup : null,
    resetPerformed: false,
    schemaChanged: false,
    legacyBooksDeleted: 0,
    userRowsMoved: 0,
    results,
  };
  await mkdir(".local", { recursive: true });
  await writeFile(
    ".local/poetry-grouping-result.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report));
}
main()
  .catch((error) => {
    console.error(
      error instanceof Error ? error.message : "Poetry grouping failed",
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
