import "dotenv/config";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { verifiedFullBookIds } from "../src/lib/catalog";
import { db } from "../src/lib/db";
import {
  inspectIllustratedCover,
  readIllustratedCoverRecords,
} from "./register-illustrated-covers";

async function main() {
  const illustrationRecords = await readIllustratedCoverRecords({
    optional: true,
  });
  const groups = await db.book.groupBy({
    by: ["visibility"],
    _count: { _all: true },
  });
  const images = await db.book.findMany({
    where: { coverUrl: { not: null } },
    select: {
      id: true,
      title: true,
      visibility: true,
      coverUrl: true,
      sources: { select: { rawMetadata: true } },
    },
    orderBy: { id: "asc" },
  });
  const details = [];
  for (const book of images) {
    if (!book.coverUrl) continue;
    const verifications = book.sources.flatMap((source) => {
      const metadata = source.rawMetadata as Record<string, unknown> | null;
      const verification = metadata?.coverVerification as
        Record<string, unknown> | undefined;
      return verification?.publicUrl === book.coverUrl ? [verification] : [];
    });
    let status = "UNVERIFIED_IMAGE_SOURCE";
    if (book.coverUrl.startsWith("/illustrated-covers/")) {
      try {
        const illustration = await inspectIllustratedCover(
          book,
          illustrationRecords,
        );
        status = illustration.kind;
      } catch {
        status = "INVALID_ILLUSTRATED_COVER";
      }
    } else if (
      verifications.some(
        (verification) => verification.status === "VERIFIED_EDITION_COVER",
      )
    ) {
      const match = /^\/verified-covers\/([a-f0-9]{64})\.(jpg|png|webp)$/.exec(
        book.coverUrl,
      );
      if (match) {
        try {
          const bytes = await readFile(
            path.join(process.cwd(), "public", book.coverUrl),
          );
          const checksum = createHash("sha256").update(bytes).digest("hex");
          status =
            checksum === match[1] &&
            verifications.some(
              (verification) => verification.imageSha256 === checksum,
            )
              ? "VERIFIED_EDITION_COVER"
              : "IMAGE_CHECKSUM_MISMATCH";
        } catch {
          status = "MISSING_VERIFIED_ASSET";
        }
      }
    }
    details.push({
      bookId: book.id,
      title: book.title,
      visibility: book.visibility,
      coverUrl: book.coverUrl,
      status,
    });
  }
  const total = groups.reduce((sum, group) => sum + group._count._all, 0);
  const published =
    groups.find((group) => group.visibility === "PUBLISHED")?._count._all ?? 0;
  const readableIds = new Set(await verifiedFullBookIds());
  const verifiedCoverIds = new Set(
    details
      .filter(({ status }) =>
        ["VERIFIED_EDITION_COVER", "ILLUSTRATED_CATALOG_COVER"].includes(
          status,
        ),
      )
      .map(({ bookId }) => bookId),
  );
  const readableWithoutVerifiedImage = [...readableIds].filter(
    (bookId) => !verifiedCoverIds.has(bookId),
  );
  const report = {
    checkedAt: new Date().toISOString(),
    totalBookRecordsScanned: total,
    publishedBookRecords: published,
    imageCoverRecords: details.length,
    typographicFallbackRecords: total - details.length,
    publishedTypographicFallbackRecords:
      published -
      details.filter((detail) => detail.visibility === "PUBLISHED").length,
    verifiedEditionCovers: details.filter(
      (detail) => detail.status === "VERIFIED_EDITION_COVER",
    ).length,
    illustratedCatalogCovers: details.filter(
      (detail) => detail.status === "ILLUSTRATED_CATALOG_COVER",
    ).length,
    readableBooks: readableIds.size,
    readableBooksWithVerifiedImage:
      readableIds.size - readableWithoutVerifiedImage.length,
    readableWithoutVerifiedImage,
    unverifiedImageRecords: details.filter(
      (detail) => detail.status === "UNVERIFIED_IMAGE_SOURCE",
    ).length,
    brokenVerifiedImages: details.filter((detail) =>
      [
        "MISSING_VERIFIED_ASSET",
        "IMAGE_CHECKSUM_MISMATCH",
        "INVALID_ILLUSTRATED_COVER",
      ].includes(detail.status),
    ).length,
    method:
      "Edition artwork and KITAPHANA catalog illustrations are tracked separately. Both require matching local image bytes and recorded provenance. Uncovered reading shelf records are listed explicitly.",
    imageRecords: details,
  };
  await mkdir("docs", { recursive: true });
  try {
    await writeFile(
      "docs/COVERS_AUDIT_BASELINE.json",
      JSON.stringify(report, null, 2) + "\n",
      { flag: "wx" },
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  await writeFile(
    "docs/COVERS_AUDIT.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify({ ...report, imageRecords: undefined }));
}
main()
  .catch((error) => {
    console.error(
      error instanceof Error ? error.message : "Cover audit failed",
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
