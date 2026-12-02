import "dotenv/config";
import { readdir, stat, writeFile } from "node:fs/promises";
import { db } from "../src/lib/db";

const dateSuffix = /,\s*(-?\d{1,4}\??)?\s*-\s*(-?\d{1,4}\??)?\s*$/;
const normalize = (name: string) =>
  name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\p{P}\p{Z}\s]+/gu, " ")
    .trim();

async function main() {
  const apply = process.argv.includes("--apply");
  const backupIndex = process.argv.indexOf("--backup");
  const backup = backupIndex < 0 ? undefined : process.argv[backupIndex + 1];
  if (
    apply &&
    (!backup ||
      !(await stat(backup)).isDirectory() ||
      !(await readdir(backup)).length)
  )
    throw new Error(
      "An existing backup directory is required before applying name corrections.",
    );
  const [authors, sources, links] = await Promise.all([
    db.author.findMany(),
    db.$queryRaw<
      {
        id: string;
        bookId: string;
        sourceUrl: string;
        metadataChecksum: string;
        names: string;
      }[]
    >`
      SELECT id, "bookId", "sourceUrl", "metadataChecksum", "rawMetadata" ->> 'Authors' AS names
      FROM "BookSource" WHERE provider = 'GUTENBERG' AND "rawMetadata" ->> 'Authors' IS NOT NULL`,
    db.bookAuthor.findMany({ select: { authorId: true, bookId: true } }),
  ]);
  const byBook = new Map(sources.map((source) => [source.bookId, source]));
  const authorBooks = new Map<string, string[]>();
  for (const link of links)
    authorBooks.set(link.authorId, [
      ...(authorBooks.get(link.authorId) ?? []),
      link.bookId,
    ]);
  const reserved = new Map(
    authors.map((author) => [normalize(author.name), author.id]),
  );
  const changes = [],
    held = [];
  for (const author of authors) {
    const dates = dateSuffix.exec(author.name);
    if (!dates || (!dates[1] && !dates[2])) continue;
    const name = author.name.slice(0, dates.index).trim();
    const evidence = (authorBooks.get(author.id) ?? [])
      .map((id) => byBook.get(id))
      .find((source) =>
        source?.names.split(";").some((raw) => raw.trim() === author.name),
      );
    const collision = reserved.get(normalize(name));
    if (!name || !evidence || (collision && collision !== author.id)) {
      held.push({
        id: author.id,
        name: author.name,
        reason: !evidence
          ? "NO_EXACT_SOURCE_CREDIT"
          : "NAME_COLLISION_REQUIRES_REVIEW",
      });
      continue;
    }
    if (apply) {
      const changed = await db.author.updateMany({
        where: { id: author.id, name: author.name },
        data: { name },
      });
      if (changed.count !== 1)
        throw new Error(`Author changed concurrently: ${author.id}`);
    }
    reserved.set(normalize(name), author.id);
    changes.push({
      authorId: author.id,
      oldName: author.name,
      name,
      retainedSlug: author.slug,
      sourceUrl: evidence.sourceUrl,
      sourceId: evidence.id,
      sourceMetadataChecksum: evidence.metadataChecksum,
      sourceLifeDates: {
        birthYear: dates[1] ?? null,
        deathYear: dates[2] ?? null,
      },
    });
  }
  const report = {
    checkedAt: new Date().toISOString(),
    apply,
    authorRecordsScanned: authors.length,
    corrected: apply ? changes.length : 0,
    proposed: changes.length,
    held,
    changes,
    method:
      "Exact original PG credit matched to an existing author relation. Only the trailing life dates move out of the display name; raw catalog evidence, IDs, slugs, biographies and all book/user relations are retained. No homonym merging.",
    deletedAuthors: 0,
    deletedUserData: 0,
  };
  await writeFile(
    apply
      ? "docs/AUTHOR_NAME_CORRECTIONS.json"
      : "docs/AUTHOR_NAME_CORRECTIONS_PLAN.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(
    JSON.stringify({
      apply,
      scanned: authors.length,
      proposed: changes.length,
      corrected: report.corrected,
      held: held.length,
    }),
  );
}
main()
  .catch((error) => {
    console.error(
      error instanceof Error ? error.message : "Name correction failed",
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
