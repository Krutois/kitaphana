import "dotenv/config";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "../src/lib/db";
async function main() {
  const bytes = await readFile(".local/poetry-reader-proof-desktop.json");
  const desktop = JSON.parse(bytes.toString("utf8"));
  const mobileBytes = await readFile(".local/poetry-reader-proof-mobile.json");
  const mobile = JSON.parse(mobileBytes.toString("utf8"));
  for (const proof of [desktop, mobile])
    if (
      proof.result !== "PASS" ||
      !proof.allOriginalTitles ||
      !proof.beginningVisible ||
      !proof.literaryEndingVisible ||
      !proof.bookmarksAndReload ||
      proof.verifiedPoemCount !== 23 ||
      proof.bookId !== desktop.bookId ||
      proof.bookFileId !== desktop.bookFileId ||
      proof.fileSha256 !== desktop.fileSha256
    )
      throw new Error("Collection browser proof mismatch");
  const file = await db.bookFile.findUniqueOrThrow({
    where: { id: desktop.bookFileId },
    include: { rights: true },
  });
  if (
    file.bookId !== desktop.bookId ||
    file.checksum !== desktop.fileSha256 ||
    file.rightsStatus !== "AUTHORIZED" ||
    file.rights?.status !== "AUTHORIZED"
  )
    throw new Error("Current collection file or rights differ");
  await db.$transaction(async (tx) => {
    const sources = await tx.bookSource.findMany({
      where: { bookId: file.bookId },
    });
    const source = sources.find(
      (source) =>
        (source.rawMetadata as Prisma.JsonObject | null)?.workType ===
        "poetry_collection",
    );
    if (!source) throw new Error("Collection source missing");
    await tx.$queryRaw`SELECT id FROM "BookSource" WHERE id=${source.id}::uuid FOR UPDATE`;
    const fresh = await tx.bookSource.findUniqueOrThrow({
      where: { id: source.id },
    });
    const raw = fresh.rawMetadata as Prisma.JsonObject;
    const collection = raw.poetryCollection as Prisma.JsonObject;
    if (collection.verifiedPoemCount !== 23)
      throw new Error("Collection changed since browser verification");
    const newest = await tx.bookFile.findFirstOrThrow({
      where: {
        bookId: file.bookId,
        format: "EPUB",
        rightsStatus: "AUTHORIZED",
      },
      orderBy: { uploadedAt: "desc" },
    });
    if (newest.id !== file.id)
      throw new Error("A newer collection version needs its own browser proof");
    const validation = {
      status: "FULLY_READABLE",
      workType: "poetry_collection",
      complete: true,
      completeForDefinedSelection: true,
      completeAgainstAllPoems: false,
      textLanguage: "kk",
      sourceEdition: String(collection.sourceEdition),
      verifiedPoemCount: 23,
      browserVerifiedAt: new Date().toISOString(),
      files: [
        {
          bookFileId: file.id,
          sha256: file.checksum,
          format: "EPUB",
          desktopProofSha256: createHash("sha256").update(bytes).digest("hex"),
          mobileProofSha256: createHash("sha256")
            .update(mobileBytes)
            .digest("hex"),
        },
      ],
    };
    await tx.bookSource.update({
      where: { id: source.id },
      data: {
        rawMetadata: {
          ...raw,
          fullBookValidation: validation,
          poetryCollection: {
            ...collection,
            readerValidationStatus: "FULLY_READABLE",
          },
        } as Prisma.InputJsonObject,
      },
    });
  });
  const report = {
    verifiedAt: new Date().toISOString(),
    bookId: file.bookId,
    bookFileId: file.id,
    sha256: file.checksum,
    poetryCollections: 1,
    verifiedPoems: 23,
    booksCounted: 1,
    originalStandaloneRowsDeleted: 0,
    browsers: ["desktop", "mobile"],
  };
  await writeFile(
    "docs/POETRY_READER_VERIFICATION.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report));
}
main()
  .catch((error) => {
    console.error(
      error instanceof Error ? error.message : "Collection confirmation failed",
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
