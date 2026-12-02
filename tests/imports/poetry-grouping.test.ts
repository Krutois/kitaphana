import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { writeFile, unlink } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import {
  isIndividualPoem,
  poetryIdentity,
  poetryRecordFingerprint,
} from "@/lib/imports/poetry";
import type { ImportManifest } from "@/lib/imports/manifest";

const source = JSON.parse(
  readFileSync(
    "data/sources/snapshots/kazakh-reading/b8d7d1ae3a8b3150dedf58abee8928883e152659e3fc25a3c4ce1d3c7b011a4f.json",
    "utf8",
  ),
) as ImportManifest;
const abai = source.records.filter(
  (record) => record.authors[0].name === "Абай Құнанбайұлы",
);
const altynsarin = source.records.find(
  (record) => record.authors[0].name === "Ыбырай Алтынсарин",
)!;

describe("poetry import identity and fail-closed source edition", () => {
  it("keeps identity after PostgreSQL JSONB reorders source-record keys", () => {
    function reorder(value: unknown): unknown {
      if (Array.isArray(value)) return value.map(reorder);
      if (value !== null && typeof value === "object")
        return Object.fromEntries(
          Object.entries(value)
            .reverse()
            .map(([key, child]) => [key, reorder(child)]),
        );
      return value;
    }
    expect(
      poetryRecordFingerprint(reorder(abai[0]) as (typeof abai)[number]),
    ).toBe(poetryRecordFingerprint(abai[0]));
  });
  it("groups the 23 actual pinned Abai poems under one author/source identity", () => {
    expect(abai).toHaveLength(23);
    expect(
      new Set(abai.map((record) => poetryIdentity(source.provider, record).key))
        .size,
    ).toBe(1);
    expect(poetryIdentity(source.provider, altynsarin).key).not.toBe(
      poetryIdentity(source.provider, abai[0]).key,
    );
  });
  it("does not mistake a collection for another standalone poem", () => {
    expect(isIndividualPoem(abai[0])).toBe(true);
    expect(
      isIndividualPoem({
        ...abai[0],
        rawMetadata: { workType: "poetry_collection" },
      }),
    ).toBe(false);
  });
  it("refuses an unidentified source edition instead of inventing a book card", () => {
    expect(() =>
      poetryIdentity(source.provider, {
        ...abai[0],
        rawMetadata: { workType: "poem" },
      }),
    ).toThrow(/verified source edition/);
  });
  it("refuses mixing authors and unreviewed translations", () => {
    expect(() =>
      poetryIdentity(source.provider, {
        ...abai[0],
        authors: [...abai[0].authors, ...altynsarin.authors],
      }),
    ).toThrow(/exactly one verified author/);
    expect(() =>
      poetryIdentity(source.provider, {
        ...abai[0],
        rawMetadata: { ...(abai[0].rawMetadata as object), translation: true },
      }),
    ).toThrow(/Translations require/);
  });
  it("rejects substituting one different or invented author on the same pinned poem", () => {
    for (const name of [
      altynsarin.authors[0].name,
      "QA invented author boundary fixture",
    ]) {
      expect(() =>
        poetryIdentity(source.provider, { ...abai[0], authors: [{ name }] }),
      ).toThrow(/single author.*do not match/);
    }
  });
  it("does not reuse a cached authorship attestation under another provider", () => {
    poetryIdentity(source.provider, abai[0]);
    expect(() => poetryIdentity("GUTENBERG", abai[0])).toThrow(
      /provider differs/,
    );
  });
  it("rejects a changed page revision or source digest even when the author name matches", () => {
    const replacements: Record<string, string | number>[] = [
      { sourceRevisionId: 1 },
      { sourceTextSha256: "0".repeat(64) },
    ];
    for (const replacement of replacements) {
      expect(() =>
        poetryIdentity(source.provider, {
          ...abai[0],
          rawMetadata: { ...(abai[0].rawMetadata as object), ...replacement },
        }),
      ).toThrow(/source revision\/text do not match/);
    }
  });
  it("requires a separately pinned acquisition attestation, not an authorVerified flag alone", async () => {
    const metadata = {
      workType: "poem",
      poetrySourceEdition: {
        key: "different-reviewed-edition",
        label: "QA source-edition boundary fixture",
        authorVerified: false,
      },
    };
    expect(() =>
      poetryIdentity(source.provider, { ...abai[0], rawMetadata: metadata }),
    ).toThrow(/verified source edition/);
    const verified = {
      ...metadata,
      poetrySourceEdition: {
        ...metadata.poetrySourceEdition,
        authorVerified: true,
      },
    };
    expect(() =>
      poetryIdentity(source.provider, { ...abai[0], rawMetadata: verified }),
    ).toThrow(/separately pinned acquisition manifest/);
    const reviewed = {
      ...abai[0],
      rawMetadata: {
        ...(abai[0].rawMetadata as object),
        ...verified,
        originalFormat: "QA alternate source-edition boundary fixture",
      },
    };
    // Metadata-only test fixture: no literary text, book rows or import job are created.
    const filename = `data/sources/poetry-attestation-fixture-${randomUUID()}.json`;
    const encoded = JSON.stringify({ ...source, records: [reviewed] });
    try {
      await writeFile(filename, encoded, { flag: "wx" });
      const checksum = createHash("sha256").update(encoded).digest("hex");
      const record = {
        ...reviewed,
        rawMetadata: {
          ...reviewed.rawMetadata,
          poetryAuthorshipEvidence: {
            manifestFile: filename,
            manifestSha256: checksum,
          },
        },
      };
      expect(poetryIdentity(source.provider, record).key).not.toBe(
        poetryIdentity(source.provider, abai[0]).key,
      );
      expect(() =>
        poetryIdentity(source.provider, {
          ...record,
          authors: altynsarin.authors,
        }),
      ).toThrow(/single author.*do not match/);
    } finally {
      await unlink(filename).catch(() => {});
    }
  });
});
