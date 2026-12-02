import "dotenv/config";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Prisma } from "@prisma/client";
import sharp from "sharp";
import { z } from "zod";
import { verifiedFullBookIds } from "../src/lib/catalog";
import { db } from "../src/lib/db";

const manifestPath = "docs/ILLUSTRATED_COVERS.json";
const illustratedCoverStatus = "ILLUSTRATED_CATALOG_COVER";
const recordSchema = z.object({
  bookId: z.string().uuid(),
  title: z.string().min(1),
  imageSha256: z.string().regex(/^[0-9a-f]{64}$/),
  publicUrl: z.string(),
  artworkPrompt: z.string().trim().min(1),
  origin: z.literal("KITAPHANA_ORIGINAL_ILLUSTRATION"),
});
export type IllustratedCoverRecord = z.infer<typeof recordSchema>;

const coverUrl = (digest: string) => `/illustrated-covers/${digest}.webp`;

export async function readIllustratedCoverRecords({ optional = false } = {}) {
  const bytes = await readFile(manifestPath, "utf8").catch((error: unknown) => {
    if (optional && (error as NodeJS.ErrnoException).code === "ENOENT")
      return null;
    throw error;
  });
  if (bytes === null) return new Map<string, IllustratedCoverRecord>();
  const { records } = z
    .object({ records: z.array(recordSchema).min(1) })
    .parse(JSON.parse(bytes));
  const byBook = new Map<string, IllustratedCoverRecord>();
  const images = new Set<string>();
  for (const record of records) {
    if (record.publicUrl !== coverUrl(record.imageSha256))
      throw new Error(
        `Illustrated cover URL differs from SHA for ${record.title}`,
      );
    if (byBook.has(record.bookId) || images.has(record.imageSha256))
      throw new Error(`Duplicate book or artwork for ${record.title}`);
    byBook.set(record.bookId, record);
    images.add(record.imageSha256);
  }
  return byBook;
}

function metadataObject(value: Prisma.JsonValue): Prisma.JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : {};
}

async function inspectAsset(record: IllustratedCoverRecord) {
  const bytes = await readFile(
    path.join("public", coverUrl(record.imageSha256)),
  );
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== record.imageSha256 || bytes.length > 2 * 1024 * 1024)
    throw new Error(
      `Illustrated cover SHA or size differs for ${record.title}`,
    );
  const image = sharp(bytes, { limitInputPixels: 12_000_000 });
  const { format, width, height, pages } = await image.metadata();
  if (
    format !== "webp" ||
    !width ||
    !height ||
    width < 300 ||
    height < 400 ||
    width * height > 12_000_000 ||
    width >= height ||
    (pages ?? 1) !== 1
  )
    throw new Error(`Cover must be a static portrait WebP for ${record.title}`);
  await image.stats();
  return { bytes: bytes.length, width, height };
}

export async function inspectIllustratedCover(
  book: {
    id: string;
    title: string;
    coverUrl: string | null;
    sources: { rawMetadata: Prisma.JsonValue }[];
  },
  records: ReadonlyMap<string, IllustratedCoverRecord>,
) {
  const record = records.get(book.id);
  if (
    !record ||
    record.title !== book.title ||
    record.publicUrl !== book.coverUrl
  )
    throw new Error(`No matching illustrated cover record for ${book.title}`);
  const asset = await inspectAsset(record);
  const registered = book.sources.some(({ rawMetadata }) => {
    const provenance = metadataObject(
      metadataObject(rawMetadata).illustratedCover ?? null,
    );
    return (
      provenance.status === illustratedCoverStatus &&
      Object.entries({ ...record, ...asset }).every(
        ([key, value]) => provenance[key] === value,
      )
    );
  });
  if (!registered)
    throw new Error(`Illustrated cover provenance differs for ${book.title}`);
  return { ...asset, sha256: record.imageSha256, kind: illustratedCoverStatus };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== "--apply"))
    throw new Error(
      "Usage: tsx scripts/register-illustrated-covers.ts [--apply]",
    );
  const apply = args.includes("--apply");
  const records = await readIllustratedCoverRecords();
  const readable = new Set(await verifiedFullBookIds());
  const plans = await Promise.all(
    [...records.values()].map(async (record) => {
      if (!readable.has(record.bookId))
        throw new Error(
          `Book is outside the verified reading shelf: ${record.title}`,
        );
      return { record, asset: await inspectAsset(record) };
    }),
  );

  async function register(tx: Prisma.TransactionClient) {
    const books = await tx.book.findMany({
      where: { id: { in: [...records.keys()] } },
      select: {
        id: true,
        title: true,
        coverUrl: true,
        languageCode: true,
        visibility: true,
        readingAvailability: true,
        sampleContent: true,
        sources: {
          select: { id: true, rawMetadata: true },
          orderBy: { id: "asc" },
        },
        files: {
          where: {
            rightsStatus: "AUTHORIZED",
            accessPolicy: "AUTHENTICATED",
            rights: { is: { status: "AUTHORIZED" } },
          },
          select: { id: true, checksum: true },
        },
      },
    });
    const byBook = new Map(books.map((book) => [book.id, book]));
    let added = 0;
    let alreadyRegistered = 0;
    for (const { record, asset } of plans) {
      const book = byBook.get(record.bookId);
      if (
        !book ||
        book.title !== record.title ||
        book.visibility !== "PUBLISHED" ||
        book.sampleContent ||
        book.readingAvailability !== "AVAILABLE"
      )
        throw new Error(
          `Current readable book identity differs for ${record.title}`,
        );
      if (book.coverUrl === record.publicUrl) {
        await inspectIllustratedCover(book, records);
        alreadyRegistered++;
        continue;
      }
      if (book.coverUrl !== null)
        throw new Error(
          `Refusing to replace the existing cover for ${record.title}`,
        );
      const source = book.sources.find(({ rawMetadata }) => {
        const validation = metadataObject(
          metadataObject(rawMetadata).fullBookValidation ?? null,
        );
        return (
          validation.status === "FULLY_READABLE" &&
          validation.complete === true &&
          validation.textLanguage === book.languageCode &&
          Array.isArray(validation.files) &&
          validation.files.some((entry) => {
            const proof = metadataObject(entry);
            return book.files.some(
              (file) =>
                file.id === proof.bookFileId && file.checksum === proof.sha256,
            );
          })
        );
      });
      if (!source)
        throw new Error(
          `No current authorized reading proof for ${record.title}`,
        );
      if (apply) {
        await tx.bookSource.update({
          where: { id: source.id },
          data: {
            rawMetadata: {
              ...metadataObject(source.rawMetadata),
              illustratedCover: {
                status: illustratedCoverStatus,
                ...record,
                ...asset,
              },
            } as Prisma.InputJsonObject,
          },
        });
        const updated = await tx.book.updateMany({
          where: { id: record.bookId, coverUrl: null },
          data: { coverUrl: record.publicUrl },
        });
        if (updated.count !== 1)
          throw new Error(`Cover changed while registering ${record.title}`);
      }
      added++;
    }
    return { added, alreadyRegistered };
  }

  const result = apply
    ? await db.$transaction(register, {
        isolationLevel: "Serializable",
        timeout: 30_000,
      })
    : await register(db);
  console.log(
    JSON.stringify({
      mode: apply ? "apply" : "preview",
      checked: plans.length,
      [apply ? "added" : "wouldAdd"]: result.added,
      alreadyRegistered: result.alreadyRegistered,
    }),
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  main()
    .catch((error: unknown) => {
      console.error(
        error instanceof Error ? error.message : "Cover registration failed",
      );
      process.exitCode = 1;
    })
    .finally(() => db.$disconnect());
}
