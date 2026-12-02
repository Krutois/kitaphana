import "dotenv/config";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import JSZip from "jszip";
import { db } from "../src/lib/db";
import { retrieveFile } from "../src/lib/storage";
import { validateEpub } from "../src/lib/epub-validation";
import { readCachedContent } from "../src/lib/imports/manifest";
import type { PoetryCollectionMetadata } from "../src/lib/imports/poetry";

const hash = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const decode = (value: string) =>
  value
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
async function main() {
  const rows = await db.bookSource.findMany({
    where: { rawMetadata: { path: ["workType"], equals: "poetry_collection" } },
    include: {
      book: {
        include: {
          files: { orderBy: { uploadedAt: "desc" }, include: { rights: true } },
          authors: { include: { author: true } },
        },
      },
    },
  });
  const results = [];
  for (const row of rows) {
    const meta = (
      row.rawMetadata as { poetryCollection?: PoetryCollectionMetadata }
    ).poetryCollection;
    if (!meta || row.book.visibility !== "PUBLISHED") continue;
    if (
      row.book.authors.length !== 1 ||
      row.book.authors[0].author.name !== meta.authorName
    )
      throw new Error("Collection author mismatch");
    const file = row.book.files.find(
      (item) =>
        item.format === "EPUB" &&
        item.rightsStatus === "AUTHORIZED" &&
        item.rights?.status === "AUTHORIZED",
    );
    if (!file) throw new Error("Collection has no authorized EPUB");
    const bytes = await retrieveFile(file.storageKey);
    if (hash(bytes) !== file.checksum)
      throw new Error("Stored EPUB checksum mismatch");
    await validateEpub(bytes);
    const zip = await JSZip.loadAsync(bytes);
    const nav = await zip.file("EPUB/nav.xhtml")!.async("string");
    const checks = [];
    const identities = new Set<string>();
    const texts = new Set<string>();
    for (const poem of meta.poems) {
      const identity = `${poem.provider}:${poem.externalId}`;
      if (identities.has(identity) || texts.has(poem.sourceTextSha256))
        throw new Error("Duplicate poem section");
      identities.add(identity);
      texts.add(poem.sourceTextSha256);
      const sourceTextPath = String(
        (poem.record.rawMetadata as { sourceTextFile: string }).sourceTextFile,
      );
      const original = await readCachedContent(
        sourceTextPath.replace(/^data\/sources\/files\//, ""),
      );
      if (
        hash(original) !== poem.sourceTextSha256 ||
        original.toString("utf8") !== poem.originalText
      )
        throw new Error("Pinned complete source poem mismatch");
      const xhtml = await zip.file(`EPUB/${poem.href}`)!.async("string");
      const work =
        /<section id="work-source" class="poem">([\s\S]*?)<\/section>/.exec(
          xhtml,
        )?.[1];
      if (!work) throw new Error("Missing original poem body");
      const paragraphs = [
        ...work.matchAll(/<p class="stanza">([\s\S]*?)<\/p>/g),
      ].map((match) => decode(match[1].replace(/<br\s*\/>/g, "\n")));
      if (paragraphs.join("\n\n") !== poem.originalText.replace(/\r\n/g, "\n"))
        throw new Error(`Line/stanza/text mismatch: ${poem.title}`);
      if (!nav.includes(`href="${poem.href}"`))
        throw new Error("Missing poem TOC entry");
      if (
        poem.contributorHistoryUrl &&
        (!xhtml.includes("Wikisource contributors") ||
          !xhtml.includes(poem.contributorHistoryUrl.replaceAll("&", "&amp;")))
      )
        throw new Error("Contributor attribution/history missing");
      const legacy = await db.bookSource.findUniqueOrThrow({
        where: {
          provider_externalId: {
            provider: poem.provider as "KAZAKH_VERIFIED",
            externalId: poem.externalId,
          },
        },
      });
      const membership = (
        legacy.rawMetadata as {
          poetryMembership?: { collectionBookId: string; sectionHref: string };
        }
      ).poetryMembership;
      if (
        membership?.collectionBookId !== row.bookId ||
        membership.sectionHref !== poem.href
      )
        throw new Error("Legacy URL mapping mismatch");
      checks.push({
        title: poem.title,
        position: poem.position,
        href: poem.href,
        sourceTextSha256: poem.sourceTextSha256,
        originalTextAndStanzasIdentical: true,
        legacyBookPreserved: legacy.bookId === poem.legacyBookId,
      });
    }
    if (checks.length !== meta.verifiedPoemCount)
      throw new Error("Poem count mismatch");
    results.push({
      bookId: row.bookId,
      slug: row.book.slug,
      author: meta.authorName,
      verifiedPoemCount: checks.length,
      generatorVersion: meta.generatorVersion,
      fileId: file.id,
      fileSha256: file.checksum,
      actualStorageBytes: bytes.length,
      checks,
      browserValidationClaimed: false,
    });
  }
  const report = {
    checkedAt: new Date().toISOString(),
    collectionCount: results.length,
    results,
  };
  await writeFile(
    "docs/POETRY_SOURCE_VERIFICATION.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(
    JSON.stringify({
      collectionsVerified: results.length,
      poemsVerified: results.reduce(
        (sum, row) => sum + row.verifiedPoemCount,
        0,
      ),
      failures: 0,
      browserValidationClaimed: false,
    }),
  );
}
main()
  .catch((error) => {
    console.error(
      error instanceof Error ? error.message : "Verification failed",
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
