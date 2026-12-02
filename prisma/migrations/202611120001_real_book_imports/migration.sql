-- CreateEnum
CREATE TYPE "ImportProvider" AS ENUM ('GUTENBERG', 'KAZAKH_VERIFIED');

-- CreateEnum
CREATE TYPE "ImportMode" AS ENUM ('METADATA', 'APPROVED_CONTENT');

-- CreateEnum
CREATE TYPE "ImportJobStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED');

-- CreateEnum
CREATE TYPE "ImportItemStatus" AS ENUM ('PENDING', 'PROCESSING', 'SUCCESS', 'DUPLICATE', 'FAILED');

-- CreateEnum
CREATE TYPE "BookRightsStatus" AS ENUM ('METADATA_ONLY', 'AUTHORIZED', 'REVOKED', 'UNVERIFIED');

-- Preserve the existing pg_trgm indexes; Prisma schema diffs do not represent
-- these manually maintained expression indexes.

-- AlterTable
ALTER TABLE "Book" ADD COLUMN     "importIdentity" TEXT;

-- CreateTable
CREATE TABLE "BookSource" (
    "id" UUID NOT NULL,
    "bookId" UUID NOT NULL,
    "provider" "ImportProvider" NOT NULL,
    "externalId" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "metadataLicense" TEXT NOT NULL,
    "metadataChecksum" TEXT NOT NULL,
    "rawMetadata" JSONB,
    "fetchedAt" TIMESTAMP(3) NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookRights" (
    "id" UUID NOT NULL,
    "bookId" UUID NOT NULL,
    "sourceId" UUID,
    "bookFileId" UUID,
    "status" "BookRightsStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "license" TEXT NOT NULL,
    "licenseUrl" TEXT,
    "jurisdiction" TEXT NOT NULL,
    "evidenceUrl" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "checkedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookRights_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportJob" (
    "id" UUID NOT NULL,
    "provider" "ImportProvider" NOT NULL,
    "mode" "ImportMode" NOT NULL,
    "status" "ImportJobStatus" NOT NULL DEFAULT 'PENDING',
    "requestedLimit" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "processedCount" INTEGER NOT NULL DEFAULT 0,
    "successCount" INTEGER NOT NULL DEFAULT 0,
    "duplicateCount" INTEGER NOT NULL DEFAULT 0,
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "manifestChecksum" TEXT NOT NULL,
    "manifestPath" TEXT NOT NULL,
    "requestedById" UUID,
    "workerToken" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportItem" (
    "id" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "externalId" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "status" "ImportItemStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "bookId" UUID,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BookSource_bookId_idx" ON "BookSource"("bookId");

-- CreateIndex
CREATE UNIQUE INDEX "BookSource_provider_externalId_key" ON "BookSource"("provider", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "BookRights_bookFileId_key" ON "BookRights"("bookFileId");

-- CreateIndex
CREATE INDEX "BookRights_bookId_status_idx" ON "BookRights"("bookId", "status");

-- CreateIndex
CREATE INDEX "ImportJob_status_leaseUntil_createdAt_idx" ON "ImportJob"("status", "leaseUntil", "createdAt");

-- CreateIndex
CREATE INDEX "ImportItem_jobId_status_ordinal_idx" ON "ImportItem"("jobId", "status", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "ImportItem_jobId_externalId_key" ON "ImportItem"("jobId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "Book_importIdentity_key" ON "Book"("importIdentity");

-- AddForeignKey
ALTER TABLE "BookSource" ADD CONSTRAINT "BookSource_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookRights" ADD CONSTRAINT "BookRights_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookRights" ADD CONSTRAINT "BookRights_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "BookSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookRights" ADD CONSTRAINT "BookRights_bookFileId_fkey" FOREIGN KEY ("bookFileId") REFERENCES "BookFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportJob" ADD CONSTRAINT "ImportJob_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportItem" ADD CONSTRAINT "ImportItem_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Counters describe completed item states, not optimistic progress.
ALTER TABLE "ImportJob" ADD CONSTRAINT "ImportJob_counts_valid" CHECK (
  "requestedLimit" BETWEEN 1 AND 1000 AND "total" BETWEEN 1 AND 1000
  AND "processedCount" BETWEEN 0 AND "total"
  AND "successCount" >= 0 AND "duplicateCount" >= 0 AND "failureCount" >= 0
  AND "processedCount" = "successCount" + "duplicateCount" + "failureCount"
);
ALTER TABLE "ImportJob" ADD CONSTRAINT "ImportJob_active_lease_valid" CHECK (
  "status" <> 'RUNNING' OR ("workerToken" IS NOT NULL AND "leaseUntil" IS NOT NULL)
);
ALTER TABLE "ImportItem" ADD CONSTRAINT "ImportItem_counters_valid" CHECK (
  "ordinal" >= 0 AND "attempts" >= 0
);
CREATE UNIQUE INDEX "BookRights_one_source_assessment_idx"
  ON "BookRights" ("bookId", "sourceId")
  WHERE "sourceId" IS NOT NULL AND "bookFileId" IS NULL;
