import { z } from "zod";
import { languageCodeSchema } from "./imports/manifest";
export const uuid = z.string().uuid();
const epubCfi = z
  .string()
  .min(12)
  .max(4000)
  .refine((value) => {
    if (!value.startsWith("epubcfi(/") || !value.endsWith(")")) return false;
    let escaped = false,
      brackets = 0;
    for (const char of value.slice(8, -1)) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === "^") {
        escaped = true;
        continue;
      }
      if (char === "[") brackets++;
      if (char === "]" && --brackets < 0) return false;
      if (char === "(" || char === ")" || /[\u0000-\u001f]/.test(char))
        return false;
    }
    return !escaped && brackets === 0 && /^epubcfi\(\/\d+\//.test(value);
  }, "Invalid EPUB CFI");
const slug = z
  .string()
  .min(2)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const imageUrl = z
  .union([
    z
      .string()
      .url()
      .refine((v) => v.startsWith("https://"), "HTTPS required"),
    z.string().regex(/^\/api\/covers\/[a-f0-9-]+$/),
  ])
  .nullable()
  .optional();
const bcryptInput = z
  .string()
  .min(1)
  .max(72)
  .refine(
    (v) => Buffer.byteLength(v, "utf8") <= 72,
    "Password exceeds 72 bytes",
  );
export const password = bcryptInput.refine(
  (value) =>
    Array.from(value).length >= 12 &&
    /\p{L}/u.test(value) &&
    /[0-9]/.test(value),
  "Use at least 12 characters, including a letter and a digit",
);
export const accountEmail = z
  .string()
  .trim()
  .max(254)
  .email()
  .transform((value) => value.toLowerCase());
export const registerSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    email: accountEmail,
    password,
  })
  .strict();
export const loginSchema = z
  .object({ email: accountEmail, password: bcryptInput })
  .strict();
export const profileSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    image: z
      .string()
      .url()
      .max(2048)
      .refine((v) => v.startsWith("https://"), "HTTPS required")
      .nullable()
      .optional(),
    preferredLocale: z.enum(["kk", "ru", "en"]).optional(),
    theme: z.enum(["dark", "light", "system"]).optional(),
    readingGoal: z.number().int().min(1).max(1000).optional(),
  })
  .strict();
export const bookSchema = z
  .object({
    slug,
    title: z.string().trim().min(1).max(1000),
    description: z.string().max(30000),
    isbn: z.string().max(20).nullable().optional(),
    publicationYear: z.number().int().min(1).max(2200).nullable().optional(),
    publisher: z.string().max(200).nullable().optional(),
    languageCode: languageCodeSchema,
    coverUrl: imageUrl,
    pageCount: z.number().int().positive().max(100000).nullable().optional(),
    visibility: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]).default("DRAFT"),
    readingAvailability: z
      .enum(["METADATA_ONLY", "AVAILABLE"])
      .default("METADATA_ONLY"),
    authorIds: z.array(uuid).max(30).default([]),
    genreIds: z.array(uuid).max(30).default([]),
  })
  .strict();
export const authorSchema = z
  .object({
    slug,
    name: z.string().trim().min(1).max(400),
    biography: z.string().max(20000).default(""),
    portraitUrl: imageUrl,
  })
  .strict();
export const genreSchema = z
  .object({
    slug,
    name: z.string().min(1).max(100),
    nameRu: z.string().max(100).nullable().optional(),
    nameEn: z.string().max(100).nullable().optional(),
    description: z.string().max(2000).default(""),
  })
  .strict();
export const collectionSchema = z
  .object({
    slug,
    title: z.string().min(1).max(200),
    description: z.string().max(20000),
    coverUrl: imageUrl,
    published: z.boolean().default(false),
    bookIds: z.array(uuid).max(200).default([]),
  })
  .strict();
export const progressSchema = z.discriminatedUnion("locationType", [
  z
    .object({
      bookFileId: uuid,
      locationType: z.literal("EPUB_CFI"),
      epubCfi,
      progressPercent: z.number().min(0).max(100),
      expectedUpdatedAt: z
        .string()
        .datetime({ offset: true })
        .nullable()
        .optional(),
      expectedUserId: uuid.optional(),
    })
    .strict(),
  z
    .object({
      bookFileId: uuid,
      locationType: z.literal("PDF_PAGE"),
      pdfPage: z.number().int().min(1).max(100000),
      pdfPageOffset: z.number().min(0).max(1).optional(),
      progressPercent: z.number().min(0).max(100),
      expectedUpdatedAt: z
        .string()
        .datetime({ offset: true })
        .nullable()
        .optional(),
      expectedUserId: uuid.optional(),
    })
    .strict(),
]);
export const bookmarkSchema = z
  .object({
    expectedUserId: uuid.optional(),
    bookFileId: uuid,
    epubCfi: epubCfi.optional(),
    pdfPage: z.number().int().min(1).max(100000).optional(),
    label: z.string().max(200).default(""),
  })
  .strict()
  .refine(
    (v) => Boolean(v.epubCfi) !== Boolean(v.pdfPage),
    "Exactly one EPUB CFI or PDF page required",
  );
