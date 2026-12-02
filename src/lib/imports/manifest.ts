import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

export const providers = [
  "GUTENBERG",
  "KAZAKH_VERIFIED",
  "OPEN_LICENSED",
] as const;
export const providerSchema = z.enum(providers);
export const modeSchema = z.enum(["METADATA", "APPROVED_CONTENT"]);
export const languageCodeSchema = z
  .string()
  .regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/);
const httpsUrl = z
  .string()
  .url()
  .max(2048)
  .refine(
    (value) => new URL(value).protocol === "https:",
    "HTTPS source URL required",
  );
const optionalYear = z
  .number()
  .int()
  .min(-4000)
  .max(2200)
  .nullable()
  .optional();
const genre = z
  .object({
    slug: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .max(100),
    name: z.string().min(1).max(100),
    nameRu: z.string().max(100).optional(),
    nameEn: z.string().max(100).optional(),
  })
  .strict();
const rights = z
  .object({
    status: z.enum(["METADATA_ONLY", "AUTHORIZED"]),
    license: z.string().trim().min(3).max(12000),
    licenseUrl: httpsUrl.optional(),
    jurisdiction: z.string().trim().min(2).max(300),
    evidenceUrl: httpsUrl,
    notes: z.string().max(20000).default(""),
    checkedAt: z.string().datetime({ offset: true }),
  })
  .strict();
const file = z
  .object({
    format: z.enum(["EPUB", "PDF"]),
    url: httpsUrl,
    sha256: z.string().regex(/^[a-f0-9]{64}$/i),
    mimeType: z.enum(["application/epub+zip", "application/pdf"]),
    contentFile: z.string().min(1).max(240),
  })
  .strict()
  .superRefine((value, ctx) => {
    const expected =
      value.format === "EPUB" ? "application/epub+zip" : "application/pdf";
    if (value.mimeType !== expected)
      ctx.addIssue({
        code: "custom",
        message: "File format and MIME type differ",
      });
    try {
      validateCachedContentPath(value.contentFile);
    } catch {
      ctx.addIssue({ code: "custom", message: "Unsafe cached file path" });
    }
    if (
      !value.contentFile
        .toLowerCase()
        .endsWith(`.${value.format.toLowerCase()}`)
    )
      ctx.addIssue({
        code: "custom",
        message: "File extension differs from format",
      });
  });
export const recordSchema = z
  .object({
    externalId: z.string().trim().min(1).max(160),
    sourceUrl: httpsUrl,
    title: z.string().trim().min(1).max(1000),
    authors: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(400),
            externalId: z.string().max(160).optional(),
            birthYear: optionalYear,
            deathYear: optionalYear,
          })
          .strict(),
      )
      .min(1)
      .max(30),
    languageCode: languageCodeSchema,
    publicationYear: z.number().int().min(1).max(2200).nullable().optional(),
    description: z.string().max(30000).optional(),
    subjects: z.array(z.string().max(1000)).max(100).optional(),
    genres: z.array(genre).max(30).optional(),
    canonicalKey: z.string().trim().min(1).max(2000).optional(),
    rights,
    files: z.array(file).max(5).default([]),
    rawMetadata: z.json().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.files.length && value.rights.status !== "AUTHORIZED")
      ctx.addIssue({
        code: "custom",
        message:
          "Cached reading files require an explicit authorized rights assessment",
      });
  });
export const manifestSchema = z
  .object({
    version: z.literal(1),
    provider: providerSchema,
    generatedAt: z.string().datetime({ offset: true }),
    metadataLicense: z.string().trim().min(3).max(12000),
    records: z.array(recordSchema).max(5000),
  })
  .strict()
  .superRefine((value, ctx) => {
    const ids = new Set<string>();
    for (const record of value.records) {
      if (ids.has(record.externalId))
        ctx.addIssue({
          code: "custom",
          message: `Duplicate source identifier ${record.externalId}`,
        });
      ids.add(record.externalId);
    }
  });
export type ImportManifest = z.infer<typeof manifestSchema>;
export type ImportRecord = z.infer<typeof recordSchema>;
export type Provider = z.infer<typeof providerSchema>;
export type Mode = z.infer<typeof modeSchema>;
const manifestNames: Record<Provider, string> = {
  GUTENBERG: "gutenberg.json",
  KAZAKH_VERIFIED: "kazakh-verified.json",
  OPEN_LICENSED: "open-licensed.json",
};
const normalize = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
export function normalizedAuthorName(name: string) {
  const parts = name.split(",").map((part) => part.trim());
  return normalize(parts.length === 2 ? `${parts[1]} ${parts[0]}` : name);
}
export function canonicalBookIdentity(
  record: Pick<
    ImportRecord,
    "title" | "languageCode" | "authors" | "canonicalKey"
  >,
) {
  // A provider's carefully curated work identity can merge alternate source IDs.
  const key =
    record.canonicalKey ??
    `${record.languageCode}|${normalize(record.title)}|${record.authors
      .map((a) => normalizedAuthorName(a.name))
      .sort()
      .join("|")}`;
  return createHash("sha256").update(key).digest("hex");
}
export function validateCachedContentPath(relative: string) {
  if (
    !/^[a-z0-9][a-z0-9/_\-.]*$/i.test(relative) ||
    relative.includes("..") ||
    relative.includes("//") ||
    !relative.includes("/")
  )
    throw new Error("Unsafe cached file path");
  const base = path.resolve("data/sources/files");
  const resolved = path.resolve(base, relative);
  if (!resolved.startsWith(base + path.sep))
    throw new Error("Unsafe cached file path");
  return resolved;
}
export async function readCachedContent(relative: string) {
  const resolved = validateCachedContentPath(relative);
  const [actual, base] = await Promise.all([
    realpath(resolved),
    realpath(path.resolve("data/sources/files")),
  ]);
  if (!actual.startsWith(base + path.sep))
    throw new Error("Cached file resolves outside trusted content directory");
  const info = await stat(actual);
  if (!info.isFile() || info.size === 0 || info.size > 25 * 1024 * 1024)
    throw new Error("Cached file size must be within 1..25 MiB");
  return readFile(actual);
}
export async function loadManifest(provider: Provider, snapshotPath?: string) {
  const manifestPath =
    snapshotPath ?? path.join("data/sources", manifestNames[provider]);
  const base = await realpath(path.resolve("data/sources"));
  const actual = await realpath(/* turbopackIgnore: true */ manifestPath);
  if (!actual.startsWith(base + path.sep) || !actual.endsWith(".json"))
    throw new Error(
      "Manifest must be a trusted JSON snapshot within data/sources",
    );
  const info = await stat(/* turbopackIgnore: true */ manifestPath);
  if (info.size > 20 * 1024 * 1024) throw new Error("Manifest exceeds 20 MiB");
  const raw = await readFile(/* turbopackIgnore: true */ manifestPath, "utf8");
  const manifest = manifestSchema.parse(JSON.parse(raw));
  if (manifest.provider !== provider)
    throw new Error("Manifest provider mismatch");
  return {
    manifest,
    manifestPath,
    checksum: createHash("sha256").update(raw).digest("hex"),
  };
}
