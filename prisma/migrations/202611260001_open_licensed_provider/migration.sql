-- Add a distinct provenance namespace without changing existing catalog or user records.
ALTER TYPE "ImportProvider" ADD VALUE IF NOT EXISTS 'OPEN_LICENSED';
