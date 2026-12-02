import "dotenv/config";
import type { Prisma } from "@prisma/client";
import { db } from "../src/lib/db";
import { verifiedFullBookIds, visibleCatalogWhere } from "../src/lib/catalog";
async function main() {
  const fullBookIds = await verifiedFullBookIds();
  const [visibleLogicalBooks, kazakhFullyReadableBooks] = await Promise.all([
    db.book.count({ where: visibleCatalogWhere }),
    db.book.count({ where: { id: { in: fullBookIds }, languageCode: "kk" } }),
  ]);
  const verified = {
    sources: { some: {} },
    sampleContent: false,
  } satisfies Prisma.BookWhereInput;
  const permittedFile = {
    rightsStatus: "AUTHORIZED",
    accessPolicy: "AUTHENTICATED",
    rights: { is: { status: "AUTHORIZED" } },
  } satisfies Prisma.BookFileWhereInput;
  const readable = {
    ...verified,
    visibility: "PUBLISHED",
    readingAvailability: "AVAILABLE",
    files: { some: permittedFile },
  } satisfies Prisma.BookWhereInput;
  const [
    verifiedRealBooks,
    readableBooks,
    kazakhLanguageBooks,
    sourceRecords,
    formatRows,
    failedImportItems,
    allDatabaseBooks,
    legacyEducationalSamples,
    storage,
    sourcesByProvider,
    booksByLanguage,
    jobsByStatus,
  ] = await db.$transaction([
    db.book.count({ where: verified }),
    db.book.count({ where: readable }),
    db.book.count({ where: { ...verified, languageCode: "kk" } }),
    db.bookSource.count({ where: { book: verified } }),
    db.bookFile.groupBy({
      by: ["format"],
      where: { ...permittedFile, book: readable },
      _count: true,
      _sum: { fileSize: true },
    }),
    db.importItem.count({ where: { status: "FAILED" } }),
    db.book.count(),
    db.book.count({ where: { sampleContent: true } }),
    db.bookFile.aggregate({ _sum: { fileSize: true } }),
    db.bookSource.groupBy({
      by: ["provider"],
      where: { book: verified },
      _count: true,
    }),
    db.book.groupBy({ by: ["languageCode"], where: verified, _count: true }),
    db.importJob.groupBy({ by: ["status"], _count: true }),
  ]);
  console.log(
    JSON.stringify(
      {
        verifiedRealBooks,
        readableBooks,
        readableBooksDefinition:
          "Legacy count of records with authorized files, including individual poems; not the logical complete-book shelf.",
        visibleLogicalBooks,
        fullyReadableBooks: fullBookIds.length,
        kazakhFullyReadableBooks,
        bibliographicRecordsWithoutVerifiedFullText:
          visibleLogicalBooks - fullBookIds.length,
        verifiedPoetryCollections: (
          await verifiedFullBookIds(["poetry_collection"])
        ).length,
        metadataOnlyBooks: verifiedRealBooks - readableBooks,
        kazakhLanguageBooks,
        sourceRecords,
        formats: formatRows.map((row) => row.format),
        failedImportItems,
        allDatabaseBooks,
        legacyEducationalSamples,
        storageBytes: storage._sum.fileSize ?? 0,
        formatsDetail: formatRows,
        sourcesByProvider,
        booksByLanguage,
        jobsByStatus,
      },
      null,
      2,
    ),
  );
}
main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : "Status failed");
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
