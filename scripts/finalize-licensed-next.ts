import "dotenv/config";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { db } from "../src/lib/db";
import { manifestSchema } from "../src/lib/imports/manifest";

/** Retain user data while retiring intermediate technical editions of this batch. */
async function main() {
  const filename = process.argv[2];
  if (!filename?.startsWith("data/sources/snapshots/modern-next/"))
    throw new Error("Pass the exact reviewed modern-next manifest.");
  const manifest = manifestSchema.parse(
    JSON.parse(await readFile(filename, "utf8")),
  );
  const obsoleteChecksums = new Set<string>();
  for (const entry of await readdir("data/sources/snapshots/modern-next")) {
    if (!entry.endsWith(".json")) continue;
    const draft = manifestSchema.parse(
      JSON.parse(
        await readFile(`data/sources/snapshots/modern-next/${entry}`, "utf8"),
      ),
    );
    for (const record of draft.records)
      for (const file of record.files) obsoleteChecksums.add(file.sha256);
  }
  const changes = [];
  for (const record of manifest.records) {
    const result = await db.$transaction(async (tx) => {
      const source = await tx.bookSource.findUniqueOrThrow({
        where: {
          provider_externalId: {
            provider: manifest.provider,
            externalId: record.externalId,
          },
        },
        include: { book: { include: { files: true } } },
      });
      const current = new Set(record.files.map((file) => file.sha256));
      const superseded = source.book.files.filter(
        (file) =>
          obsoleteChecksums.has(file.checksum) && !current.has(file.checksum),
      );
      for (const file of superseded) {
        // No deletes: shelves, bookmarks and file-specific reading positions stay.
        await tx.bookFile.update({
          where: { id: file.id },
          data: { accessPolicy: "ADMIN_ONLY" },
        });
      }
      let correctedGenreLinks = 0;
      if (
        (record.rawMetadata as { workType?: string })?.workType === "nonfiction"
      ) {
        correctedGenreLinks = (
          await tx.bookGenre.deleteMany({
            where: {
              bookId: source.bookId,
              genre: { slug: "science-fiction" },
            },
          })
        ).count;
      }
      return {
        title: record.title,
        bookId: source.bookId,
        supersededTechnicalFiles: superseded.length,
        correctedGenreLinks,
      };
    });
    changes.push(result);
  }
  const report = {
    manifest: filename,
    checkedAt: new Date().toISOString(),
    changes,
    deletedBooks: 0,
    deletedUserData: 0,
  };
  await writeFile(
    "docs/LICENSED_NEXT_FINALIZATION.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report));
}
main()
  .catch((error) => {
    console.error(
      error instanceof Error ? error.message : "Finalization failed",
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
