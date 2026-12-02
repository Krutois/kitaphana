import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { ApiError, checkOrigin, rateLimit } from "../security";
import { uuid } from "../validation";
import { modeSchema, providerSchema } from "./manifest";
import {
  availableImportSources,
  createImportJob,
  publicJob,
  retryImportJob,
  controlImportJob,
} from "./service";
const requestSchema = z
  .object({
    provider: providerSchema,
    mode: modeSchema.default("METADATA"),
    limit: z.number().int().min(1).max(1000),
  })
  .strict();
async function smallJson(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json"))
    throw new ApiError(415, "CONTENT_TYPE", "JSON body required.");
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "INVALID_JSON", "JSON body required.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 4096) {
        await reader.cancel();
        throw new ApiError(
          413,
          "BODY_TOO_LARGE",
          "Import request exceeds limit.",
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Invalid JSON.");
  }
}
export async function importsHttp(
  request: Request,
  id?: string,
  retry = false,
) {
  try {
    checkOrigin(request);
    const actor = await requireAdmin();
    if (id) uuid.parse(id);
    if (request.method === "POST") {
      await rateLimit(`imports:${actor.id}`, 20, 3600);
      if (retry && id) {
        const job = await retryImportJob(id, actor.id);
        return NextResponse.json(
          { data: publicJob(job) },
          { headers: { "Cache-Control": "no-store" } },
        );
      }
      if (id) {
        const payload = z
          .object({ action: z.enum(["PAUSE", "RESUME"]) })
          .strict()
          .parse(await smallJson(request));
        const job = await controlImportJob(id, payload.action, actor.id);
        return NextResponse.json(
          { data: publicJob(job) },
          { headers: { "Cache-Control": "no-store" } },
        );
      }
      const payload = requestSchema.parse(await smallJson(request));
      const job = await createImportJob(
        payload.provider,
        payload.mode,
        payload.limit,
        actor.id,
      );
      return NextResponse.json(
        { data: publicJob(job) },
        { status: 201, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (request.method !== "GET")
      throw new ApiError(405, "METHOD_NOT_ALLOWED", "Method not allowed.");
    const url = new URL(request.url);
    if (!id) {
      const [jobs, sources, total, readable, storage, formats, jobStatuses] =
        await Promise.all([
          db.importJob.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
          availableImportSources(),
          db.book.count({
            where: { visibility: "PUBLISHED", sampleContent: false },
          }),
          db.book.count({
            where: {
              visibility: "PUBLISHED",
              sampleContent: false,
              readingAvailability: "AVAILABLE",
              files: {
                some: {
                  rightsStatus: "AUTHORIZED",
                  accessPolicy: "AUTHENTICATED",
                  rights: { status: "AUTHORIZED" },
                },
              },
            },
          }),
          db.bookFile.aggregate({ _sum: { fileSize: true } }),
          db.bookFile.groupBy({
            by: ["format"],
            _count: true,
            _sum: { fileSize: true },
          }),
          db.importJob.groupBy({ by: ["status"], _count: true }),
        ]);
      return NextResponse.json(
        {
          data: jobs.map(publicJob),
          sources,
          summary: {
            total,
            readable,
            metadataOnly: total - readable,
            storageBytes: storage._sum.fileSize ?? 0,
            formats,
            jobStatuses,
          },
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    const job = await db.importJob.findUnique({ where: { id } });
    if (!job) throw new ApiError(404, "NOT_FOUND", "Import job not found.");
    const page = Math.max(
        1,
        Math.floor(Number(url.searchParams.get("page")) || 1),
      ),
      pageSize = Math.min(
        100,
        Math.max(1, Math.floor(Number(url.searchParams.get("pageSize")) || 25)),
      );
    const status = z
      .enum(["PENDING", "PROCESSING", "SUCCESS", "DUPLICATE", "FAILED"])
      .optional()
      .parse(url.searchParams.get("status") ?? undefined);
    const where = { jobId: id, status };
    const [total, items] = await Promise.all([
      db.importItem.count({ where }),
      db.importItem.findMany({
        where,
        orderBy: { ordinal: "asc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return NextResponse.json(
      {
        data: { job: publicJob(job), items },
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.ceil(total / pageSize),
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof ApiError)
      return NextResponse.json(
        { error: { code: error.code, message: error.message } },
        { status: error.status, headers: { "Cache-Control": "no-store" } },
      );
    if (error instanceof ZodError)
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid import request.",
          },
        },
        { status: 400 },
      );
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Unable to process the import request.",
        },
      },
      { status: 500 },
    );
  }
}
