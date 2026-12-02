import "dotenv/config";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "../src/lib/db";
import { manifestSchema } from "../src/lib/imports/manifest";

async function main() {
  const paths = process.argv.slice(2);
  if (!paths.length)
    throw new Error(
      "Pass the exact source manifests that passed full-books-ui verification.",
    );
  let confirmed = 0;
  for (const filename of paths) {
    const bytes = await readFile(filename);
    const manifest = manifestSchema.parse(JSON.parse(bytes.toString("utf8")));
    for (const record of manifest.records) {
      const metadata = record.rawMetadata as Prisma.JsonObject | undefined;
      const validation = metadata?.fullBookValidation as
        Prisma.JsonObject | undefined;
      if (
        !validation ||
        validation.complete !== true ||
        !["novel", "novella", "short-story-collection", "nonfiction", "poetry_collection"].includes(
          String(validation.workType),
        )
      )
        throw new Error(`Not a complete edition: ${record.externalId}`);
      const source = await db.bookSource.findUniqueOrThrow({
        where: {
          provider_externalId: {
            provider: manifest.provider,
            externalId: record.externalId,
          },
        },
        include: {
          book: { include: { files: { include: { rights: true } } } },
        },
      });
      const proofs = [];
      for (const original of record.files) {
        const proofPath = `.local/full-books-proof/${manifest.provider}-${record.externalId}-${original.sha256}.json`;
        const proofBytes = await readFile(proofPath);
        const proof = JSON.parse(proofBytes.toString("utf8"));
        const file = source.book.files.find(
          (candidate) =>
            candidate.id === proof.bookFileId &&
            candidate.checksum === original.sha256 &&
            candidate.format === original.format,
        );
        if (
          !file ||
          file.rightsStatus !== "AUTHORIZED" ||
          file.rights?.status !== "AUTHORIZED" ||
          file.accessPolicy !== "AUTHENTICATED" ||
          proof.result !== "PASS" ||
          proof.browser !== "desktop" ||
          proof.bookId !== source.bookId ||
          proof.fileSha256 !== original.sha256 ||
          proof.textLanguage !== record.languageCode ||
          proof.externalId !== record.externalId ||
          proof.provider !== manifest.provider
        )
          throw new Error(`Proof/file/rights mismatch: ${proofPath}`);
        if (
          file.format === "EPUB" &&
          (proof.beginningVisible !== true ||
            proof.literaryEndingVisible !== true ||
            proof.firstTextAnchor !== validation.firstTextAnchor ||
            proof.endingTextAnchor !== validation.endingTextAnchor)
        )
          throw new Error(
            `Missing authentic visible beginning/end: ${proofPath}`,
          );
        if (
          file.format === "PDF" &&
          (!(proof.pageCount > 1) ||
            !Array.isArray(proof.pageTexts) ||
            ![1, Math.ceil(proof.pageCount / 2), proof.pageCount].every(
              (page) =>
                proof.pageTexts.some(
                  (item: { page: number; text: string }) =>
                    item.page === page && item.text?.trim(),
                ),
            ) ||
            (validation.lastContentPage &&
              (proof.meaningfulEndingVisible !== true ||
                proof.meaningfulEndPage !== validation.lastContentPage)))
        )
          throw new Error(`Missing first/middle/final PDF page: ${proofPath}`);
        proofs.push({
          bookFileId: file.id,
          sha256: file.checksum,
          format: file.format,
          browserVerifiedAt: String(proof.verifiedAt),
          proofSha256: createHash("sha256").update(proofBytes).digest("hex"),
          ...(file.format === "PDF"
            ? { actualPageCount: proof.pageCount }
            : {}),
        });
      }
      if (!proofs.length)
        throw new Error(`No verified file: ${record.externalId}`);
      const checked = {
        ...validation,
        ...(proofs.some((proof) => proof.format === "PDF")
          ? { pdfAuditPending: false }
          : {}),
        status: "FULLY_READABLE",
        textLanguage: record.languageCode,
        files: proofs,
        sourceManifest: filename,
        sourceManifestSha256: createHash("sha256").update(bytes).digest("hex"),
        browserVerifiedAt: new Date().toISOString(),
      };
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "BookSource" WHERE id=${source.id}::uuid FOR UPDATE`;
        const fresh = await tx.bookSource.findUniqueOrThrow({
          where: { id: source.id },
        });
        const freshMetadata = fresh.rawMetadata as Prisma.JsonObject | null;
        const poetry = freshMetadata?.poetryCollection as Prisma.JsonObject | undefined;
        if (validation.workType === "poetry_collection" &&
            (!poetry || poetry.verifiedPoemCount !== (metadata?.poetryCollection as Prisma.JsonObject | undefined)?.verifiedPoemCount))
          throw new Error(`Poetry selection changed since browser verification: ${record.externalId}`);
        await tx.bookSource.update({
          where: { id: source.id },
          data: {
            rawMetadata: {
              ...metadata,
              ...freshMetadata,
              ...(validation.workType === "poetry_collection" && poetry
                ? { poetryCollection: { ...poetry, readerValidationStatus: "FULLY_READABLE" } }
                : {}),
              fullBookValidation: checked,
            } as Prisma.InputJsonObject,
          },
        });
      });
      console.log(
        JSON.stringify({
          confirmed: ++confirmed,
          provider: manifest.provider,
          externalId: record.externalId,
          title: record.title,
          language: record.languageCode,
          files: proofs.length,
        }),
      );
    }
  }
  console.log(
    JSON.stringify({
      confirmedFullBooks: confirmed,
      poemsCounted: 0,
      schemaChanged: false,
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
