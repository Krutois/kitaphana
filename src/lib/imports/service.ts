import { createHash, randomUUID } from "node:crypto";
import { Prisma, type ImportJob, type ImportItem } from "@prisma/client";
import { PDFDocument } from "pdf-lib";
import { db } from "../db";
import { ApiError } from "../security";
import { storeFile } from "../storage";
import { validateEpub } from "../epub-validation";
import { groupPoemImport, isIndividualPoem } from "./poetry";
import {
  canonicalBookIdentity,
  normalizedAuthorName,
  loadManifest,
  readCachedContent,
  type ImportManifest,
  type ImportRecord,
  type Mode,
  type Provider,
} from "./manifest";

const LEASE_MS = 180000;
const MAX_AUTO_ATTEMPTS = 3;
const asJson = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
export function publicJob(job: ImportJob) {
  const fields = [
    "id",
    "provider",
    "mode",
    "status",
    "requestedLimit",
    "total",
    "processedCount",
    "successCount",
    "duplicateCount",
    "failureCount",
    "requestedById",
    "leaseUntil",
    "startedAt",
    "completedAt",
    "lastError",
    "createdAt",
    "updatedAt",
  ] as const;
  return Object.fromEntries(
    fields
      .filter((field) => job[field] !== undefined)
      .map((field) => [field, job[field]]),
  ) as Pick<ImportJob, (typeof fields)[number]>;
}
export async function availableImportSources() {
  return Promise.all(
    (["GUTENBERG", "KAZAKH_VERIFIED", "OPEN_LICENSED"] as const).map(
      async (provider) => {
        try {
          const { manifest } = await loadManifest(provider);
          return {
            provider,
            available: true,
            metadataRecords: manifest.records.length,
            approvedContentRecords: manifest.records.filter(
              (r) => r.rights.status === "AUTHORIZED" && r.files.length > 0,
            ).length,
          };
        } catch {
          return {
            provider,
            available: false,
            metadataRecords: 0,
            approvedContentRecords: 0,
          };
        }
      },
    ),
  );
}
export async function createImportJob(
  provider: Provider,
  mode: Mode,
  limit: number,
  actorId?: string,
  snapshotPath?: string,
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000)
    throw new ApiError(400, "INVALID_LIMIT", "Import limit must be 1..1000.");
  let loaded: Awaited<ReturnType<typeof loadManifest>>;
  try {
    loaded = await loadManifest(provider, snapshotPath);
  } catch {
    throw new ApiError(
      503,
      "SOURCE_UNAVAILABLE",
      "The verified source manifest is unavailable or invalid.",
    );
  }
  const records = loaded.manifest.records
    .filter(
      (record) =>
        mode === "METADATA" ||
        (record.rights.status === "AUTHORIZED" && record.files.length > 0),
    )
    .slice(0, limit);
  if (!records.length)
    throw new ApiError(
      400,
      "EMPTY_IMPORT",
      "No eligible source records are available for this mode.",
    );
  return db.$transaction(async (tx) => {
    const job = await tx.importJob.create({
      data: {
        provider,
        mode,
        requestedLimit: limit,
        total: records.length,
        manifestChecksum: loaded.checksum,
        manifestPath: loaded.manifestPath,
        requestedById: actorId,
        items: {
          createMany: {
            data: records.map((record, ordinal) => ({
              externalId: record.externalId,
              ordinal,
            })),
          },
        },
      },
    });
    await tx.auditLog.create({
      data: {
        actorId,
        action: "IMPORT_QUEUED",
        entity: "ImportJob",
        entityId: job.id,
        metadata: { provider, mode, total: records.length },
      },
    });
    return job;
  });
}
export async function retryImportJob(id: string, actorId?: string) {
  const original = await db.importJob.findUnique({ where: { id } });
  if (!original) throw new ApiError(404, "NOT_FOUND", "Import job not found.");
  let pinned: Awaited<ReturnType<typeof loadManifest>>;
  try {
    pinned = await loadManifest(original.provider, original.manifestPath);
  } catch {
    throw new ApiError(
      503,
      "SOURCE_UNAVAILABLE",
      "The verified source manifest is unavailable or invalid.",
    );
  }
  if (pinned.checksum !== original.manifestChecksum)
    throw new ApiError(
      409,
      "MANIFEST_CHANGED",
      "Verified manifest changed. Create a new import job instead of retrying this snapshot.",
    );
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "ImportJob" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const job = await tx.importJob.findUnique({ where: { id } });
    if (!job) throw new ApiError(404, "NOT_FOUND", "Import job not found.");
    if (job.status === "PAUSED")
      throw new ApiError(
        409,
        "IMPORT_PAUSED",
        "Resume the paused job explicitly before retrying failed items.",
      );
    if (
      job.status === "RUNNING" &&
      job.leaseUntil &&
      job.leaseUntil > new Date()
    )
      throw new ApiError(
        409,
        "IMPORT_BUSY",
        "The worker is still processing this job.",
      );
    const failed = await tx.importItem.updateMany({
      where: { jobId: id, status: { in: ["FAILED", "PROCESSING"] } },
      data: {
        status: "PENDING",
        errorCode: null,
        errorMessage: null,
        processedAt: null,
      },
    });
    const pending = await tx.importItem.count({
      where: { jobId: id, status: "PENDING" },
    });
    if (!failed.count && !pending)
      throw new ApiError(
        409,
        "NOTHING_TO_RETRY",
        "There are no failed or interrupted items to retry.",
      );
    const counts = await tx.importItem.groupBy({
      by: ["status"],
      where: { jobId: id },
      _count: true,
    });
    const count = (status: string) =>
      counts.find((row) => row.status === status)?._count ?? 0;
    const updated = await tx.importJob.update({
      where: { id },
      data: {
        status: "PENDING",
        workerToken: null,
        leaseUntil: null,
        completedAt: null,
        lastError: null,
        successCount: count("SUCCESS"),
        duplicateCount: count("DUPLICATE"),
        failureCount: count("FAILED"),
        processedCount: count("SUCCESS") + count("DUPLICATE") + count("FAILED"),
      },
    });
    await tx.auditLog.create({
      data: {
        actorId,
        action: "IMPORT_RETRY",
        entity: "ImportJob",
        entityId: id,
        metadata: { resetItems: failed.count, pendingItems: pending },
      },
    });
    return updated;
  });
}
export async function controlImportJob(
  id: string,
  action: "PAUSE" | "RESUME",
  actorId?: string,
) {
  // Verify the pinned snapshot before making a paused job eligible again.
  const original = await db.importJob.findUnique({ where: { id } });
  if (!original) throw new ApiError(404, "NOT_FOUND", "Import job not found.");
  if (action === "RESUME" && original.status === "PAUSED") {
    let pinned: Awaited<ReturnType<typeof loadManifest>>;
    try {
      pinned = await loadManifest(original.provider, original.manifestPath);
    } catch {
      throw new ApiError(
        503,
        "SOURCE_UNAVAILABLE",
        "Pinned source snapshot is unavailable.",
      );
    }
    if (pinned.checksum !== original.manifestChecksum)
      throw new ApiError(
        409,
        "MANIFEST_CHANGED",
        "Pinned source snapshot changed; paused job cannot be resumed.",
      );
  }
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "ImportJob" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const job = await tx.importJob.findUnique({ where: { id } });
    if (!job) throw new ApiError(404, "NOT_FOUND", "Import job not found.");
    if (action === "PAUSE" && job.status === "PAUSED") return job;
    if (action === "RESUME" && ["PENDING", "RUNNING"].includes(job.status))
      return job;
    if (
      (action === "PAUSE" && !["PENDING", "RUNNING"].includes(job.status)) ||
      (action === "RESUME" && job.status !== "PAUSED")
    )
      throw new ApiError(
        409,
        "IMPORT_TERMINAL",
        "This job cannot change to the requested state.",
      );
    // A concurrent pause may have happened after the initial read. Never resume
    // a newly paused job without checking its pinned snapshot.
    if (action === "RESUME" && original.status !== "PAUSED")
      throw new ApiError(
        409,
        "IMPORT_STATE_CHANGED",
        "Job state changed; retry resume to verify its snapshot.",
      );
    await tx.importItem.updateMany({
      where: { jobId: id, status: "PROCESSING" },
      data: { status: "PENDING" },
    });
    const counts = await tx.importItem.groupBy({
      by: ["status"],
      where: { jobId: id },
      _count: true,
    });
    const count = (status: string) =>
      counts.find((row) => row.status === status)?._count ?? 0;
    const updated = await tx.importJob.update({
      where: { id },
      data: {
        status: action === "PAUSE" ? "PAUSED" : "PENDING",
        workerToken: null,
        leaseUntil: null,
        completedAt: null,
        successCount: count("SUCCESS"),
        duplicateCount: count("DUPLICATE"),
        failureCount: count("FAILED"),
        processedCount: count("SUCCESS") + count("DUPLICATE") + count("FAILED"),
      },
    });
    await tx.auditLog.create({
      data: {
        actorId,
        action: `IMPORT_${action}`,
        entity: "ImportJob",
        entityId: id,
      },
    });
    return updated;
  });
}
function slugFor(provider: Provider, record: ImportRecord) {
  const slug =
    record.title
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 82) || "book";
  const suffix =
    record.externalId
      .replace(/[^a-z0-9]+/gi, "-")
      .toLowerCase()
      .slice(0, 24) ||
    createHash("sha256").update(record.externalId).digest("hex").slice(0, 12);
  return `${slug}-${provider === "GUTENBERG" ? "pg" : "kk"}-${suffix}`;
}
function authorSlug(name: string) {
  const prefix =
    name
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 70) || "author";
  return `${prefix}-${createHash("sha256").update(name.normalize("NFKC").toLowerCase()).digest("hex").slice(0, 12)}`;
}
function safeError(error: unknown) {
  if (error instanceof ApiError)
    return { code: error.code, message: error.message.slice(0, 500) };
  if (error instanceof Prisma.PrismaClientKnownRequestError)
    return {
      code: error.code,
      message: "Database constraint prevented importing this record.",
    };
  if (
    error instanceof Error &&
    "code" in error &&
    ["ENOENT", "ENOTDIR"].includes(String(error.code))
  )
    return {
      code: "SOURCE_FILE_MISSING",
      message:
        "A verified source file is missing. Reacquire the source snapshot before retrying.",
    };
  return {
    code: "IMPORT_ITEM_FAILED",
    message:
      "The verified record could not be processed. Check the worker storage and source configuration before retrying.",
  };
}
async function prepareFiles(record: ImportRecord, mode: Mode) {
  if (mode !== "APPROVED_CONTENT") return [];
  if (record.rights.status !== "AUTHORIZED")
    throw new ApiError(
      403,
      "RIGHTS_UNVERIFIED",
      "Full-text rights have not been verified.",
    );
  const prepared = [];
  for (const file of record.files) {
    const bytes = await readCachedContent(file.contentFile);
    const checksum = createHash("sha256").update(bytes).digest("hex");
    if (checksum !== file.sha256.toLowerCase())
      throw new ApiError(
        400,
        "CHECKSUM_MISMATCH",
        "Cached original file does not match its verified checksum.",
      );
    if (file.format === "EPUB") await validateEpub(bytes);
    else {
      if (bytes.subarray(0, 5).toString() !== "%PDF-")
        throw new ApiError(400, "INVALID_PDF", "The source file is not a PDF.");
      const document = await PDFDocument.load(bytes, {
        ignoreEncryption: false,
      });
      if (document.isEncrypted || document.getPageCount() < 1)
        throw new ApiError(
          400,
          "INVALID_PDF",
          "The source PDF cannot be read safely.",
        );
    }
    const storageKey = `imports/${checksum.slice(0, 2)}/${checksum}.${file.format.toLowerCase()}`;
    try {
      await storeFile(storageKey, bytes, file.mimeType);
    } catch (error) {
      if (!(
        error instanceof Error &&
        "code" in error &&
        error.code === "EEXIST"
      ))
        throw error;
    }
    prepared.push({ ...file, checksum, storageKey, fileSize: bytes.length });
  }
  return prepared;
}
type ImportFence = { jobId: string; workerToken: string };
async function assertFence(tx: Prisma.TransactionClient, fence: ImportFence) {
  const held = await tx.$queryRaw<
    Array<{ id: string }>
  >`SELECT "id" FROM "ImportJob" WHERE "id" = ${fence.jobId}::uuid AND "workerToken" = ${fence.workerToken} AND "status" = 'RUNNING' AND "leaseUntil" > (NOW() AT TIME ZONE 'UTC') FOR UPDATE`;
  if (!held.length)
    throw new ApiError(
      409,
      "IMPORT_LEASE_LOST",
      "Another worker owns this import lease. Resume processing with its current worker.",
    );
}
export async function upsertImportRecord(
  manifest: ImportManifest,
  record: ImportRecord,
  mode: Mode,
  fence?: ImportFence,
  transaction?: Prisma.TransactionClient,
): Promise<{ bookId: string; duplicate: boolean }> {
  if (isIndividualPoem(record))
    return groupPoemImport(
      manifest,
      record,
      mode,
      (source, collection, selectedMode, client) =>
        upsertImportRecord(source, collection, selectedMode, fence, client),
      transaction,
      fence ? (client) => assertFence(client, fence) : undefined,
    );
  const identity = canonicalBookIdentity(record);
  const metadataChecksum = createHash("sha256")
    .update(JSON.stringify(record))
    .digest("hex");
  const prepared = await prepareFiles(record, mode);
  const persist = async (tx: Prisma.TransactionClient) => {
    if (fence) await assertFence(tx, fence);
    // Serialize one source and canonical work across independent jobs. These
    // PostgreSQL transaction locks never expose a source key to a remote URL.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${manifest.provider}:${record.externalId}`}, 0))`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${identity}, 0))`;
    const existingSource = await tx.bookSource.findUnique({
      where: {
        provider_externalId: {
          provider: manifest.provider,
          externalId: record.externalId,
        },
      },
      include: { book: true },
    });
    if (mode === "METADATA" && existingSource) {
      // A bibliographic refresh neither re-assesses an edition's rights nor
      // invalidates verification of unchanged files. Keep its edition and
      // derived annotations; record the new catalog evidence separately.
      await tx.$queryRaw`SELECT id FROM "BookSource" WHERE id = ${existingSource.id}::uuid FOR UPDATE`;
      const fresh = await tx.bookSource.findUniqueOrThrow({
        where: { id: existingSource.id },
      });
      const previous = fresh.rawMetadata;
      const previousObject =
        previous !== null &&
        typeof previous === "object" &&
        !Array.isArray(previous)
          ? (previous as Prisma.JsonObject)
          : {};
      await tx.bookSource.update({
        where: { id: fresh.id },
        data: {
          rawMetadata: asJson({
            ...previousObject,
            bibliographicRefresh: {
              sourceUrl: record.sourceUrl,
              metadataLicense: manifest.metadataLicense,
              checksum: metadataChecksum,
              fetchedAt: manifest.generatedAt,
              rawMetadata: record.rawMetadata ?? {
                subjects: record.subjects ?? [],
                authors: record.authors,
                originalTitle: record.title,
                languageCode: record.languageCode,
              },
            },
          }),
        },
      });
      return { bookId: existingSource.bookId, duplicate: true };
    }
    if (
      mode === "APPROVED_CONTENT" &&
      existingSource?.metadataChecksum === metadataChecksum &&
      prepared.length
    ) {
      // A replay of the same edition must preserve its reading proof and any
      // rights or cover decisions recorded after the original import.
      const attached = await tx.bookFile.findMany({
        where: {
          bookId: existingSource.bookId,
          OR: prepared.map(({ checksum, format }) => ({ checksum, format })),
        },
        select: { checksum: true, format: true },
      });
      if (
        prepared.every(({ checksum, format }) =>
          attached.some(
            (file) => file.checksum === checksum && file.format === format,
          ),
        )
      )
        return { bookId: existingSource.bookId, duplicate: true };
    }
    let book =
      existingSource?.book ??
      (await tx.book.findUnique({ where: { importIdentity: identity } }));
    // Preserve a pre-existing bibliographic record when title/language and an
    // exact verified author name match. User shelves and progress keep their IDs.
    if (!book) {
      const namedAuthors = new Set(
        record.authors.map((author) => normalizedAuthorName(author.name)),
      );
      const candidates = await tx.book.findMany({
        where: {
          title: { equals: record.title, mode: "insensitive" },
          languageCode: record.languageCode,
          sources: { none: {} },
        },
        include: { authors: { include: { author: true } } },
        take: 100,
      });
      book =
        candidates.find((candidate) =>
          candidate.authors.some((link) =>
            namedAuthors.has(normalizedAuthorName(link.author.name)),
          ),
        ) ?? null;
    }
    const duplicate = Boolean(book);
    if (!book) {
      book = await tx.book.create({
        data: {
          slug: slugFor(manifest.provider, record),
          title: record.title,
          description: record.description ?? "",
          languageCode: record.languageCode,
          publicationYear: record.publicationYear ?? null,
          visibility:
            (record.rawMetadata as Prisma.JsonObject | undefined)?.workType ===
              "poetry_collection" &&
            Number(
              (
                (record.rawMetadata as Prisma.JsonObject)
                  .poetryCollection as Prisma.JsonObject
              )?.verifiedPoemCount,
            ) < 2
              ? "DRAFT"
              : "PUBLISHED",
          readingAvailability: "METADATA_ONLY",
          importIdentity: identity,
        },
      });
    } else if (!book.importIdentity) {
      book = await tx.book.update({
        where: { id: book.id },
        data: { importIdentity: identity },
      });
    }
    for (let sortOrder = 0; sortOrder < record.authors.length; sortOrder++) {
      const named = record.authors[sortOrder];
      let author = await tx.author.findFirst({
        where: { name: { equals: named.name, mode: "insensitive" } },
      });
      if (!author && named.name.includes(",")) {
        const parts = named.name.split(",").map((part) => part.trim());
        if (parts.length === 2)
          author = await tx.author.findFirst({
            where: {
              name: {
                equals: `${parts[1]} ${parts[0]}`,
                mode: "insensitive",
              },
            },
          });
      }
      if (!author)
        author = await tx.author.upsert({
          where: { slug: authorSlug(named.name) },
          create: { slug: authorSlug(named.name), name: named.name },
          update: {},
        });
      await tx.bookAuthor.upsert({
        where: { bookId_authorId: { bookId: book.id, authorId: author.id } },
        create: { bookId: book.id, authorId: author.id, sortOrder },
        update: {},
      });
    }
    for (const tagged of record.genres ?? []) {
      const genre = await tx.genre.upsert({
        where: { slug: tagged.slug },
        create: tagged,
        update: {},
      });
      await tx.bookGenre.upsert({
        where: { bookId_genreId: { bookId: book.id, genreId: genre.id } },
        create: { bookId: book.id, genreId: genre.id },
        update: {},
      });
    }
    const sourceData = {
      sourceUrl: record.sourceUrl,
      metadataLicense: manifest.metadataLicense,
      metadataChecksum,
      rawMetadata: asJson(
        record.rawMetadata ?? {
          subjects: record.subjects ?? [],
          authors: record.authors,
          originalTitle: record.title,
          languageCode: record.languageCode,
        },
      ),
      fetchedAt: new Date(manifest.generatedAt),
    };
    const source = await tx.bookSource.upsert({
      where: {
        provider_externalId: {
          provider: manifest.provider,
          externalId: record.externalId,
        },
      },
      create: {
        ...sourceData,
        bookId: book.id,
        provider: manifest.provider,
        externalId: record.externalId,
      },
      update: sourceData,
    });
    const rightsData = {
      status: record.rights.status,
      license: record.rights.license,
      licenseUrl: record.rights.licenseUrl ?? null,
      jurisdiction: record.rights.jurisdiction,
      evidenceUrl: record.rights.evidenceUrl,
      notes: record.rights.notes,
      checkedAt: new Date(record.rights.checkedAt),
    };
    const sourceRights = await tx.bookRights.findFirst({
      where: { bookId: book.id, sourceId: source.id, bookFileId: null },
    });
    if (sourceRights)
      await tx.bookRights.update({
        where: { id: sourceRights.id },
        data: rightsData,
      });
    else
      await tx.bookRights.create({
        data: { ...rightsData, bookId: book.id, sourceId: source.id },
      });
    if (record.rights.status === "METADATA_ONLY") {
      // A later source assessment cannot leave older source files readable.
      await tx.bookRights.updateMany({
        where: { sourceId: source.id, bookFileId: { not: null } },
        data: { ...rightsData },
      });
    }
    let addedFiles = 0;
    for (const file of prepared) {
      const existing = await tx.bookFile.findFirst({
        where: {
          bookId: book.id,
          checksum: file.checksum,
          format: file.format,
        },
      });
      let saved = existing;
      if (!saved) {
        // The storage object can be deduplicated, but BookFile.storageKey is
        // unique. A byte-identical source cannot silently migrate across books.
        const keyOwner = await tx.bookFile.findUnique({
          where: { storageKey: file.storageKey },
        });
        if (keyOwner && keyOwner.bookId !== book.id)
          throw new ApiError(
            409,
            "FILE_ALREADY_OWNED",
            "The identical file is already attached to another bibliographic record.",
          );
        saved = await tx.bookFile.create({
          data: {
            bookId: book.id,
            format: file.format,
            storageKey: file.storageKey,
            originalFilename: file.contentFile.split("/").at(-1)!,
            mimeType: file.mimeType,
            fileSize: file.fileSize,
            checksum: file.checksum,
            rightsStatus: "AUTHORIZED",
            accessPolicy: "AUTHENTICATED",
            license: record.rights.license,
          },
        });
        addedFiles++;
      }
      await tx.bookRights.upsert({
        where: { bookFileId: saved.id },
        create: {
          ...rightsData,
          bookId: book.id,
          sourceId: source.id,
          bookFileId: saved.id,
        },
        update: rightsData,
      });
    }
    if (prepared.length)
      await tx.book.update({
        where: { id: book.id },
        data: { readingAvailability: "AVAILABLE" },
      });
    return { bookId: book.id, duplicate: duplicate && addedFiles === 0 };
  };
  return transaction
    ? persist(transaction)
    : db.$transaction(persist, { timeout: 30000 });
}
async function refreshJobCounts(id: string, token: string) {
  const counts = await db.importItem.groupBy({
    by: ["status"],
    where: { jobId: id },
    _count: true,
  });
  const count = (status: string) =>
    counts.find((row) => row.status === status)?._count ?? 0;
  const done = count("SUCCESS") + count("DUPLICATE") + count("FAILED");
  const waiting = count("PENDING") + count("PROCESSING");
  await db.importJob.updateMany({
    where: { id, workerToken: token, status: "RUNNING" },
    data: {
      processedCount: done,
      successCount: count("SUCCESS"),
      duplicateCount: count("DUPLICATE"),
      failureCount: count("FAILED"),
      status: waiting ? "PENDING" : count("FAILED") ? "PARTIAL" : "COMPLETED",
      completedAt: waiting ? null : new Date(),
      workerToken: null,
      leaseUntil: null,
    },
  });
}
export async function runImportBatch(
  options: { batchSize?: number; jobId?: string } = {},
) {
  const batchSize = options.batchSize ?? 25;
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 25)
    throw new ApiError(400, "INVALID_BATCH_SIZE", "Batch size must be 1..25.");
  const now = new Date(),
    token = randomUUID();
  const job = await db.$transaction(async (tx) => {
    const candidates = await tx.$queryRaw<
      Array<{ id: string; startedAt: Date | null }>
    >`SELECT "id", "startedAt" FROM "ImportJob" WHERE ("status" = 'PENDING' OR ("status" = 'RUNNING' AND "leaseUntil" < (NOW() AT TIME ZONE 'UTC'))) AND (${options.jobId ?? null}::uuid IS NULL OR "id" = ${options.jobId ?? null}::uuid) ORDER BY "createdAt" ASC FOR UPDATE SKIP LOCKED LIMIT 1`;
    if (!candidates.length) return null;
    const selected = await tx.importJob.update({
      where: { id: candidates[0].id },
      data: {
        status: "RUNNING",
        workerToken: token,
        leaseUntil: new Date(Date.now() + LEASE_MS),
        startedAt: candidates[0].startedAt ?? now,
        lastError: null,
      },
    });
    await tx.importItem.updateMany({
      where: { jobId: selected.id, status: "PROCESSING" },
      data: { status: "PENDING" },
    });
    return selected;
  });
  if (!job) return { processed: 0, jobId: null };
  try {
    const loaded = await loadManifest(job.provider, job.manifestPath);
    if (loaded.checksum !== job.manifestChecksum)
      throw new ApiError(
        409,
        "MANIFEST_CHANGED",
        "Verified manifest changed after this job was queued. Create a new job instead.",
      );
    const records = new Map(
      loaded.manifest.records.map((record) => [record.externalId, record]),
    );
    const items = await db.importItem.findMany({
      where: { jobId: job.id, status: "PENDING" },
      orderBy: { ordinal: "asc" },
      take: batchSize,
    });
    for (const item of items) {
      const heartbeat = await db.importJob.updateMany({
        where: {
          id: job.id,
          workerToken: token,
          status: "RUNNING",
          leaseUntil: { gt: new Date() },
        },
        data: { leaseUntil: new Date(Date.now() + LEASE_MS) },
      });
      if (!heartbeat.count)
        throw new ApiError(
          409,
          "IMPORT_LEASE_LOST",
          "The import lease is no longer held by this worker.",
        );
      const held = await db.$transaction(async (tx) => {
        await assertFence(tx, { jobId: job.id, workerToken: token });
        return tx.importItem.updateMany({
          where: { id: item.id, jobId: job.id, status: "PENDING" },
          data: { status: "PROCESSING" },
        });
      });
      if (!held.count) continue;
      await processItem(
        item,
        records.get(item.externalId),
        loaded.manifest,
        job.mode,
        { jobId: job.id, workerToken: token },
      );
      // Counts update after every item, so the administration view reflects
      // real completed operations even while a batch is still running.
      const counts = await db.importItem.groupBy({
        by: ["status"],
        where: { jobId: job.id },
        _count: true,
      });
      const count = (status: string) =>
        counts.find((row) => row.status === status)?._count ?? 0;
      await db.importJob.updateMany({
        where: { id: job.id, workerToken: token, status: "RUNNING" },
        data: {
          processedCount:
            count("SUCCESS") + count("DUPLICATE") + count("FAILED"),
          successCount: count("SUCCESS"),
          duplicateCount: count("DUPLICATE"),
          failureCount: count("FAILED"),
        },
      });
    }
    await refreshJobCounts(job.id, token);
    return { processed: items.length, jobId: job.id };
  } catch (error) {
    const failure = safeError(error);
    await db.importJob.updateMany({
      where: { id: job.id, workerToken: token, status: "RUNNING" },
      data: {
        status: failure.code === "IMPORT_LEASE_LOST" ? "PENDING" : "FAILED",
        lastError: failure.message,
        workerToken: null,
        leaseUntil: null,
        completedAt: failure.code === "IMPORT_LEASE_LOST" ? null : new Date(),
      },
    });
    return { processed: 0, jobId: job.id, error: failure.code };
  }
}
async function processItem(
  item: ImportItem,
  record: ImportRecord | undefined,
  manifest: ImportManifest,
  mode: Mode,
  fence: ImportFence,
) {
  for (let attempt = 0; attempt < MAX_AUTO_ATTEMPTS; attempt++) {
    const attemptHeld = await db.importItem.updateMany({
      where: {
        id: item.id,
        status: "PROCESSING",
        job: {
          workerToken: fence.workerToken,
          status: "RUNNING",
          leaseUntil: { gt: new Date() },
        },
      },
      data: { attempts: { increment: 1 } },
    });
    if (!attemptHeld.count)
      throw new ApiError(
        409,
        "IMPORT_LEASE_LOST",
        "The import item is no longer owned by this worker.",
      );
    try {
      if (!record)
        throw new ApiError(
          400,
          "MISSING_RECORD",
          "Source record is absent from the pinned manifest.",
        );
      const result = await upsertImportRecord(manifest, record, mode, fence);
      const saved = await db.importItem.updateMany({
        where: {
          id: item.id,
          status: "PROCESSING",
          job: {
            workerToken: fence.workerToken,
            status: "RUNNING",
            leaseUntil: { gt: new Date() },
          },
        },
        data: {
          status: result.duplicate ? "DUPLICATE" : "SUCCESS",
          bookId: result.bookId,
          errorCode: null,
          errorMessage: null,
          processedAt: new Date(),
        },
      });
      if (!saved.count)
        throw new ApiError(
          409,
          "IMPORT_LEASE_LOST",
          "The import item lease changed before its result was recorded.",
        );
      return;
    } catch (error) {
      const failure = safeError(error);
      if (failure.code === "IMPORT_LEASE_LOST") throw error;
      const retryable =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P1001", "P1002", "P2024", "P2034"].includes(error.code);
      if (retryable && attempt < MAX_AUTO_ATTEMPTS - 1) {
        await new Promise((resolve) =>
          setTimeout(resolve, 250 * (attempt + 1)),
        );
        continue;
      }
      const failed = await db.importItem.updateMany({
        where: {
          id: item.id,
          status: "PROCESSING",
          job: {
            workerToken: fence.workerToken,
            status: "RUNNING",
            leaseUntil: { gt: new Date() },
          },
        },
        data: {
          status: "FAILED",
          errorCode: failure.code,
          errorMessage: failure.message,
          processedAt: new Date(),
        },
      });
      if (!failed.count)
        throw new ApiError(
          409,
          "IMPORT_LEASE_LOST",
          "The import item lease changed before its error was recorded.",
        );
      return;
    }
  }
}
