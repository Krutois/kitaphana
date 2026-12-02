import "dotenv/config";
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import sharp from "sharp";
import { Prisma } from "@prisma/client";
import { db } from "../src/lib/db";
import { manifestSchema } from "../src/lib/imports/manifest";

const checksum = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const option = (name: string) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
};
const attributes = (tag: string) =>
  Object.fromEntries(
    Array.from(
      tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g),
      (match) => [match[1], match[2] ?? match[3]],
    ),
  );

async function main() {
  const filename = option("--manifest");
  if (!filename)
    throw new Error(
      "Pass --manifest with a reviewed complete edition and cover provenance.",
    );
  const apply = process.argv.includes("--apply");
  if (apply) {
    const backup = option("--backup");
    if (!backup || (await stat(backup)).size === 0)
      throw new Error(
        "Applying cover changes requires the existing nonempty backup path via --backup.",
      );
  }
  const manifestBytes = await readFile(filename);
  const manifest = manifestSchema.parse(
    JSON.parse(manifestBytes.toString("utf8")),
  );
  const report: Record<string, unknown>[] = [];
  for (const record of manifest.records) {
    const metadata = record.rawMetadata as Prisma.JsonObject | undefined;
    const validation = metadata?.fullBookValidation as
      Prisma.JsonObject | undefined;
    const editionSource = validation?.editionSource;
    const standardEbooks =
      editionSource === "STANDARD_EBOOKS" &&
      record.sourceUrl.startsWith("https://standardebooks.org/ebooks/");
    const projectGutenberg =
      editionSource === "PROJECT_GUTENBERG" &&
      manifest.provider === "GUTENBERG" &&
      /^\d+$/.test(record.externalId) &&
      record.sourceUrl ===
        `https://www.gutenberg.org/ebooks/${record.externalId}` &&
      typeof validation?.reviewedCoverSha256 === "string";
    if (
      (!standardEbooks && !projectGutenberg) ||
      record.rights.status !== "AUTHORIZED"
    )
      throw new Error(
        `An exact reviewed edition cover is required: ${record.externalId}`,
      );
    const artists = (
      (validation?.contributorsReviewed ?? []) as Prisma.JsonObject[]
    ).filter(
      (person) =>
        Array.isArray(person.roles) &&
        person.roles.some((role) => role === "art" || role === "ill"),
    );
    if (
      !artists.length ||
      artists.some(
        (person) =>
          typeof person.deathYear !== "number" ||
          person.deathYear > new Date().getUTCFullYear() - 71 ||
          typeof person.lifeSourceSha256 !== "string",
      )
    )
      throw new Error(
        `Cover-art lifetime evidence is missing: ${record.externalId}`,
      );
    const original = record.files.find((file) => file.format === "EPUB");
    if (!original)
      throw new Error(`Missing EPUB edition: ${record.externalId}`);
    const fileRoot = path.resolve("data/sources/files");
    const epubPath = path.resolve(fileRoot, original.contentFile);
    if (!epubPath.startsWith(fileRoot + path.sep))
      throw new Error("Unsafe source path");
    const epubBytes = await readFile(epubPath);
    if (checksum(epubBytes) !== original.sha256)
      throw new Error(`Source EPUB checksum changed: ${record.externalId}`);
    const source = await db.bookSource.findUniqueOrThrow({
      where: {
        provider_externalId: {
          provider: manifest.provider,
          externalId: record.externalId,
        },
      },
      include: { book: { include: { files: { include: { rights: true } } } } },
    });
    const matchingFile = source.book.files.find(
      (file) =>
        file.checksum === original.sha256 &&
        file.rightsStatus === "AUTHORIZED" &&
        file.rights?.status === "AUTHORIZED",
    );
    if (!matchingFile)
      throw new Error(
        `The reviewed edition is not an imported authorized file: ${record.externalId}`,
      );
    const archive = await JSZip.loadAsync(epubBytes);
    const packagePath = String(validation?.packagePath);
    const opf = await archive.file(packagePath)?.async("string");
    if (!opf) throw new Error("Missing recorded OPF");
    const items = Array.from(opf.matchAll(/<item\b[^>]*>/g), (match) =>
      attributes(match[0]),
    );
    const cover = items.find((item) =>
      item.properties?.split(/\s+/).includes("cover-image"),
    );
    if (
      !cover ||
      !["image/jpeg", "image/png", "image/webp"].includes(cover["media-type"])
    )
      throw new Error(
        `No original supported raster cover in OPF: ${record.externalId}`,
      );
    const imagePath = path.posix.normalize(
      path.posix.join(path.posix.dirname(packagePath), cover.href),
    );
    if (
      imagePath.startsWith("../") ||
      imagePath.startsWith("/") ||
      imagePath.includes("\\")
    )
      throw new Error("Unsafe cover archive path");
    const bytes = await archive.file(imagePath)?.async("nodebuffer");
    if (!bytes || bytes.length > 5 * 1024 * 1024)
      throw new Error("Invalid bounded image payload");
    const image = await sharp(bytes, {
      limitInputPixels: 40_000_000,
    }).metadata();
    if (
      !image.width ||
      !image.height ||
      image.width < 300 ||
      image.height < 400 ||
      !["jpeg", "png", "webp"].includes(image.format ?? "")
    )
      throw new Error("Invalid or undersized cover image");
    const actualMime =
      image.format === "jpeg" ? "image/jpeg" : `image/${image.format}`;
    if (actualMime !== cover["media-type"])
      throw new Error(
        "The source OPF cover MIME differs from its actual bytes",
      );
    const extension = image.format === "jpeg" ? "jpg" : image.format!;
    const sha256 = checksum(bytes);
    if (projectGutenberg && sha256 !== validation?.reviewedCoverSha256)
      throw new Error(
        `Reviewed cover differs from the EPUB: ${record.externalId}`,
      );
    const publicUrl = `/verified-covers/${sha256}.${extension}`;
    const verification = {
      status: "VERIFIED_EDITION_COVER",
      source: editionSource,
      editionSourceUrl: record.sourceUrl,
      sourceManifest: filename,
      sourceManifestSha256: checksum(manifestBytes),
      sourceEpubSha256: original.sha256,
      bookFileId: matchingFile.id,
      archivePath: imagePath,
      imageSha256: sha256,
      mimeType: cover["media-type"],
      width: image.width,
      height: image.height,
      bytes: bytes.length,
      publicUrl,
      license: record.rights.license,
      licenseUrl: record.rights.licenseUrl ?? null,
      jurisdiction: record.rights.jurisdiction,
      reviewedArtContributors: artists,
      checkedAt: new Date().toISOString(),
      imageBytesUnmodified: true,
      note: "Raster cover from the exact imported EPUB. The source layout and original artwork are retained.",
    };
    if (apply) {
      await mkdir("public/verified-covers", { recursive: true });
      const target = path.join("public", publicUrl);
      try {
        const existing = await readFile(target);
        if (checksum(existing) !== sha256)
          throw new Error("Immutable cover asset collision");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        await writeFile(target, bytes, { flag: "wx" });
      }
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "BookSource" WHERE id=${source.id}::uuid FOR UPDATE`;
        const fresh = await tx.bookSource.findUniqueOrThrow({
          where: { id: source.id },
        });
        const rawMetadata = fresh.rawMetadata as Prisma.JsonObject | null;
        await tx.bookSource.update({
          where: { id: source.id },
          data: {
            rawMetadata: {
              ...rawMetadata,
              coverVerification: verification,
            } as Prisma.InputJsonObject,
          },
        });
        await tx.book.update({
          where: { id: source.bookId },
          data: { coverUrl: publicUrl },
        });
      });
    }
    report.push({
      bookId: source.bookId,
      title: source.book.title,
      provider: manifest.provider,
      externalId: record.externalId,
      applied: apply,
      ...verification,
    });
    console.log(
      JSON.stringify({
        verified: report.length,
        externalId: record.externalId,
        title: source.book.title,
        width: image.width,
        height: image.height,
        applied: apply,
      }),
    );
  }
  await mkdir("docs", { recursive: true });
  await writeFile(
    option("--report") ??
      (apply
        ? "docs/VERIFIED_COVERS_IMPORT.json"
        : "docs/VERIFIED_COVERS_PREPARATION.json"),
    JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        apply,
        verified: report.length,
        records: report,
      },
      null,
      2,
    ) + "\n",
  );
}
main()
  .catch((error) => {
    console.error(
      error instanceof Error ? error.message : "Cover preparation failed",
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
