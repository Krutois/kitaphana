import "dotenv/config";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { db } from "../src/lib/db";
import {
  getBooks,
  verifiedFullBookIds,
  visibleCatalogWhere,
} from "../src/lib/catalog";
import { retrieveFile } from "../src/lib/storage";
import { validateEpub } from "../src/lib/epub-validation";
import { validatePdf } from "../src/lib/pdf-validation";
import type { Prisma } from "@prisma/client";

async function main() {
  const [all, published, visible, authors, files, sources] = await Promise.all([
    db.book.count(),
    db.book.count({ where: { visibility: "PUBLISHED" } }),
    db.book.count({ where: visibleCatalogWhere }),
    db.author.count(),
    db.bookFile.findMany({
      where: {
        book: {
          visibility: "PUBLISHED",
          sampleContent: false,
          sources: { some: {} },
        },
      },
      include: {
        rights: true,
        book: { select: { title: true, languageCode: true } },
      },
    }),
    db.bookSource.findMany({
      select: {
        id: true,
        bookId: true,
        provider: true,
        externalId: true,
        sourceUrl: true,
        rawMetadata: true,
      },
    }),
  ]);
  const outcomes = [];
  for (const file of files) {
    try {
      const bytes = await retrieveFile(file.storageKey);
      const checksum = createHash("sha256").update(bytes).digest("hex");
      if (checksum !== file.checksum || bytes.byteLength !== file.fileSize)
        throw new Error("File checksum/size mismatch");
      if (file.format === "EPUB") await validateEpub(bytes);
      else await validatePdf(bytes);
      outcomes.push({
        bookId: file.bookId,
        bookFileId: file.id,
        title: file.book.title,
        format: file.format,
        sha256: checksum,
        bytes: bytes.byteLength,
        permitted:
          file.rightsStatus === "AUTHORIZED" &&
          file.rights?.status === "AUTHORIZED" &&
          file.accessPolicy === "AUTHENTICATED",
        validation: "PASS",
      });
    } catch (error) {
      outcomes.push({
        bookId: file.bookId,
        bookFileId: file.id,
        title: file.book.title,
        format: file.format,
        validation: "FAIL",
        error: error instanceof Error ? error.message : "File unavailable",
      });
    }
  }
  const ids = await verifiedFullBookIds();
  const full = await db.book.findMany({
    where: { id: { in: ids } },
    include: {
      sources: {
        select: {
          provider: true,
          externalId: true,
          sourceUrl: true,
          rawMetadata: true,
        },
      },
      authors: { include: { author: true } },
      files: {
        where: {
          rightsStatus: "AUTHORIZED",
          rights: { is: { status: "AUTHORIZED" } },
        },
        select: { id: true, format: true, checksum: true },
        orderBy: { uploadedAt: "desc" },
      },
    },
  });
  const verified = full.map((book) => {
    const source = book.sources.find(
      (source) =>
        (
          (source.rawMetadata as Prisma.JsonObject | null)
            ?.fullBookValidation as Prisma.JsonObject | undefined
        )?.status === "FULLY_READABLE",
    )!;
    const v = (source.rawMetadata as Prisma.JsonObject)
      .fullBookValidation as Prisma.JsonObject;
    return {
      bookId: book.id,
      title: book.title,
      authors: book.authors.map((a) => a.author.name),
      languageCode: book.languageCode,
      workType: v.workType,
      sourceUrl: source.sourceUrl,
      provider: source.provider,
      externalId: source.externalId,
      sourceEdition: v.sourceEdition,
      files: v.files,
    };
  });
  const reading = await getBooks({ shelf: "reading", pageSize: 48 });
  const poetry = await getBooks({ shelf: "poetry", pageSize: 48 });
  const legacyPoems = sources.filter(
    (s) => (s.rawMetadata as Prisma.JsonObject | null)?.workType === "poem",
  );
  const permitted = outcomes.filter(
    (file) =>
      file.validation === "PASS" && "permitted" in file && file.permitted,
  );
  const unavailable = await db.book.count({
    where: {
      AND: [
        visibleCatalogWhere,
        {
          OR: [
            { readingAvailability: "METADATA_ONLY" },
            {
              files: {
                none: {
                  rightsStatus: "AUTHORIZED",
                  accessPolicy: "AUTHENTICATED",
                  OR: [
                    { rights: { is: null } },
                    { rights: { is: { status: "AUTHORIZED" } } },
                  ],
                },
              },
            },
          ],
        },
      ],
    },
  });
  const bibliography = await db.book.findMany({
    where: { AND: [visibleCatalogWhere, { id: { notIn: ids } }] },
    select: {
      id: true,
      title: true,
      languageCode: true,
      authors: { select: { author: { select: { name: true } } } },
      sources: { select: { sourceUrl: true } },
      files: { select: { id: true, rightsStatus: true } },
    },
    orderBy: [{ languageCode: "asc" }, { title: "asc" }, { id: "asc" }],
  });
  const tsv = (value: string) => value.replace(/[\t\r\n]+/g, " ");
  const unavailableReport = "docs/UNAVAILABLE_FULL_TEXT.tsv";
  await writeFile(
    unavailableReport,
    [
      "bookId\ttitle\tauthors\tlanguage\treason\tsources",
      ...bibliography.map((book) =>
        [
          book.id,
          book.title,
          book.authors.map((entry) => entry.author.name).join("; "),
          book.languageCode,
          book.files.some((file) => file.rightsStatus === "AUTHORIZED")
            ? "Full edition/browser verification not confirmed"
            : "No authorized full text attached",
          book.sources.map((source) => source.sourceUrl).join("; "),
        ]
          .map(tsv)
          .join("\t"),
      ),
    ].join("\n") + "\n",
  );
  const [logicalImageCovers, baseline] = await Promise.all([
    db.book.count({
      where: { AND: [visibleCatalogWhere, { coverUrl: { not: null } }] },
    }),
    import("node:fs/promises").then(({ readFile }) =>
      readFile(".local/library-expansion-baseline.json", "utf8")
        .then((text) => JSON.parse(text) as { authors: number })
        .catch((error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT") return null;
          throw error;
        }),
    ),
  ]);
  const report = {
    checkedAt: new Date().toISOString(),
    totalBookRecords: all,
    publishedRecords: published,
    visibleLogicalRecords: visible,
    authorRecords: authors,
    realAuthorRecordsAddedThisRun: baseline ? authors - baseline.authors : null,
    visibleImageCoverRecords: logicalImageCovers,
    visibleTypographicCoverRecords: visible - logicalImageCovers,
    fullyReadableBooks: verified.length,
    fullyReadableProseBooks: verified.filter(
      (b) => b.workType !== "poetry_collection",
    ).length,
    kazakhFullyReadableBooks: verified.filter((b) => b.languageCode === "kk")
      .length,
    kazakhCompleteProseBooks: verified.filter(
      (b) => b.languageCode === "kk" && b.workType !== "poetry_collection",
    ).length,
    metadataOnlyVisibleRecords: unavailable,
    bibliographicRecordsWithoutVerifiedFullText: bibliography.length,
    unavailableFullTextReport: unavailableReport,
    legacyIndividualPoemsHidden: legacyPoems.length,
    poetryCollections: poetry.pagination.total,
    readingCatalogTotal: reading.pagination.total,
    readingCatalogFullyReadablePercent: reading.pagination.total ? 100 : 0,
    readingPercentDefinition:
      "Reading shelf requires current exact authorized file ID/SHA and a source+browser verification; metadata-only records excluded by filtering, not deleted. Count includes each verified curated poetry collection once.",
    novels: verified.filter((b) => b.workType === "novel").length,
    novellas: verified.filter((b) => b.workType === "novella").length,
    shortStoryCollections: verified.filter(
      (b) => b.workType === "short-story-collection",
    ).length,
    sourceFileVersionsChecked: outcomes.length,
    permittedEpubFileVersions: permitted.filter((f) => f.format === "EPUB")
      .length,
    permittedPdfFileVersions: permitted.filter((f) => f.format === "PDF")
      .length,
    brokenFiles: outcomes.filter((f) => f.validation === "FAIL").length,
    rightsHeldFileVersions: outcomes.filter(
      (f) => "permitted" in f && !f.permitted,
    ).length,
    failedImportItems: await db.importItem.count({
      where: { status: "FAILED" },
    }),
    fullReaderProofs: verified,
    fileChecks: outcomes,
  };
  await writeFile(
    "docs/LIBRARY_FILES_AUDIT.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  const counts = Object.fromEntries(
    Object.entries(report).filter(
      ([key]) => !["fullReaderProofs", "fileChecks"].includes(key),
    ),
  );
  console.log(JSON.stringify(counts));
}
main()
  .catch((error) => {
    console.error(
      error instanceof Error ? error.message : "Library audit failed",
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
