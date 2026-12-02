import "dotenv/config";
import { writeFile } from "node:fs/promises";
import { db } from "../src/lib/db";
const normalize = (name: string) =>
  name
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\p{P}\p{Z}\s]+/gu, " ")
    .trim();
async function main() {
  const authors = await db.author.findMany({
    include: { _count: { select: { books: true } } },
  });
  const groups = new Map<string, typeof authors>();
  for (const author of authors) {
    const key = normalize(author.name);
    groups.set(key, [...(groups.get(key) ?? []), author]);
  }
  const sources = await db.bookSource.findMany({
    select: {
      provider: true,
      externalId: true,
      sourceUrl: true,
      rawMetadata: true,
      book: {
        select: {
          authors: {
            select: { authorId: true, author: { select: { name: true } } },
          },
        },
      },
    },
  });
  const matched = new Set<string>();
  let tested = 0,
    matchedLinks = 0;
  const unresolved: { provider: string; externalId: string; author: string }[] =
    [];
  for (const source of sources) {
    const metadata = source.rawMetadata as Record<string, unknown> | null;
    const candidates: string[] = [];
    if (typeof metadata?.Authors === "string")
      for (const raw of metadata.Authors.split(";")) {
        const credit = raw.replace(/\s*\[[^\]]+\]/g, "").trim();
        candidates.push(credit);
        candidates.push(
          credit.replace(
            /,\s*(-?\d{1,4}\??)?\s*-\s*(-?\d{1,4}\??)?\s*$/,
            (suffix, birth, death) => (birth || death ? "" : suffix),
          ),
        );
      }
    if (Array.isArray(metadata?.authors))
      for (const value of metadata.authors) {
        if (
          value &&
          typeof value === "object" &&
          "name" in value &&
          typeof value.name === "string"
        )
          candidates.push(value.name);
      }
    if (
      metadata?.poetryCollection &&
      typeof metadata.poetryCollection === "object" &&
      "authorName" in metadata.poetryCollection &&
      typeof metadata.poetryCollection.authorName === "string"
    )
      candidates.push(metadata.poetryCollection.authorName);
    if (!candidates.length) continue;
    const names = new Set(
      candidates.flatMap((name) => {
        const pieces = name.split(",").map((p) => p.trim());
        return [
          normalize(name),
          ...(pieces.length === 2
            ? [normalize(pieces[1] + " " + pieces[0])]
            : []),
        ];
      }),
    );
    for (const link of source.book.authors) {
      tested++;
      if (names.has(normalize(link.author.name))) {
        matched.add(link.authorId);
        matchedLinks++;
      } else if (unresolved.length < 100)
        unresolved.push({
          provider: source.provider,
          externalId: source.externalId,
          author: link.author.name,
        });
    }
  }
  const report = {
    checkedAt: new Date().toISOString(),
    scope:
      "Every author record inspected for empty/control-character names and exact normalized duplicate candidates; source-supported name matching is not an independent biography verification of every person.",
    totalAuthorRecords: authors.length,
    unreferenced: authors.filter((a) => !a._count.books).length,
    emptyOrControlNames: authors
      .filter((a) => !a.name.trim() || /[\u0000-\u001f]/.test(a.name))
      .map((a) => ({ id: a.id, name: a.name })),
    duplicateCandidates: [...groups.values()]
      .filter((g) => g.length > 1)
      .map((g) =>
        g.map((a) => ({
          id: a.id,
          name: a.name,
          bookReferences: a._count.books,
        })),
      ),
    sourceMatchedAuthors: matched.size,
    sourceMatchedNamedAuthors: authors.filter(
      (author) =>
        matched.has(author.id) &&
        !/^(Various|Anonymous|Unknown)$/i.test(author.name),
    ).length,
    sourceRelationsChecked: tested,
    sourceMatchedRelations: matchedLinks,
    unresolvedNameSamples: unresolved,
    collectiveOrUnspecifiedCredits: authors
      .filter((a) => /^(Various|Anonymous|Unknown)$/i.test(a.name))
      .map((a) => ({ name: a.name, references: a._count.books })),
    authorsCorrected: 0,
    authorsDeleted: 0,
    automaticHomonymMerges: 0,
  };
  await writeFile(
    "docs/AUTHORS_AUDIT.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(
    JSON.stringify({
      totalAuthorRecords: report.totalAuthorRecords,
      sourceMatchedAuthors: matched.size,
      sourceRelationsChecked: tested,
      sourceMatchedRelations: matchedLinks,
      duplicateGroups: report.duplicateCandidates.length,
      invalidNames: report.emptyOrControlNames.length,
      changed: 0,
    }),
  );
}
main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : "Audit failed");
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
