import { describe, expect, it } from "vitest";
import path from "node:path";
import {
  canonicalBookIdentity,
  normalizedAuthorName,
  manifestSchema,
  recordSchema,
  validateCachedContentPath,
} from "@/lib/imports/manifest";
import { approvedRecord, metadataManifest, metadataRecord } from "./fixtures";

describe("strict attributed import manifests (isolated test fixtures)", () => {
  it("rejects whitespace-only source identity, titles, author names and curated keys", () => {
    for (const patch of [
      { externalId: "   " },
      { title: "   " },
      { authors: [{ name: "   " }] },
      { canonicalKey: "   " },
    ]) {
      expect(
        recordSchema.safeParse({ ...metadataRecord(), ...patch }).success,
      ).toBe(false);
    }
  });
  it("accepts verified-shape metadata without inventing publication year or text files", () => {
    const value = manifestSchema.parse(metadataManifest());
    expect(value.records[0].publicationYear).toBeNull();
    expect(value.records[0].files).toEqual([]);
    expect(value.records[0].rights.status).toBe("METADATA_ONLY");
    expect(value.records[0].languageCode).toBe("en");
  });

  it("rejects duplicate external source IDs before a job is created", () => {
    const fixture = metadataManifest();
    expect(
      manifestSchema.safeParse({
        ...fixture,
        records: [...fixture.records, ...fixture.records],
      }).success,
    ).toBe(false);
  });

  it("rejects unknown providers and unsupported manifest versions", () => {
    for (const patch of [
      { provider: "ARBITRARY_REMOTE_URL" },
      { version: 2 },
    ]) {
      expect(
        manifestSchema.safeParse({ ...metadataManifest(), ...patch }).success,
      ).toBe(false);
    }
  });

  it.each(["sourceUrl", "externalId", "rights"])(
    "requires attribution field %s",
    (field) => {
      const fixture: Record<string, unknown> = metadataRecord();
      delete fixture[field];
      expect(recordSchema.safeParse(fixture).success).toBe(false);
    },
  );

  it.each(["license", "jurisdiction", "evidenceUrl", "checkedAt"])(
    "requires rights evidence field %s",
    (field) => {
      const fixture = metadataRecord();
      const rights: Record<string, unknown> = { ...fixture.rights };
      delete rights[field];
      expect(recordSchema.safeParse({ ...fixture, rights }).success).toBe(
        false,
      );
    },
  );

  it.each([
    "http://www.gutenberg.org/ebooks/1342",
    "javascript:alert(1)",
    "file:///private/book.epub",
  ])("rejects non-HTTPS attribution %s", (sourceUrl) => {
    expect(
      recordSchema.safeParse({ ...metadataRecord(), sourceUrl }).success,
    ).toBe(false);
  });

  it("does not permit reading files on a metadata-only assessment", () => {
    expect(
      recordSchema.safeParse({
        ...approvedRecord(),
        rights: metadataRecord().rights,
      }).success,
    ).toBe(false);
  });

  it("requires consistent file format, MIME, extension and digest shape", () => {
    const fixture = approvedRecord();
    expect(recordSchema.safeParse(fixture).success).toBe(true);
    for (const patch of [
      { mimeType: "application/pdf" },
      { format: "PDF" },
      { sha256: "not-a-checksum" },
      { contentFile: "gutenberg/pg1342.exe" },
    ]) {
      expect(
        recordSchema.safeParse({
          ...fixture,
          files: [{ ...fixture.files[0], ...patch }],
        }).success,
      ).toBe(false);
    }
  });

  it("rejects fabricated unsupported fields rather than silently accepting them", () => {
    expect(
      recordSchema.safeParse({
        ...metadataRecord(),
        rating: 4.9,
        pageCount: 123,
      }).success,
    ).toBe(false);
  });

  it("preserves explicit original language and rejects a human-language label as a code", () => {
    expect(recordSchema.parse(metadataRecord()).languageCode).toBe("en");
    expect(
      recordSchema.safeParse({
        ...metadataRecord(),
        languageCode: "Kazakh translation",
      }).success,
    ).toBe(false);
  });

  it("does not invent publication years or accept invalid dates", () => {
    for (const publicationYear of [0, 2201, 1813.5]) {
      expect(
        recordSchema.safeParse({ ...metadataRecord(), publicationYear })
          .success,
      ).toBe(false);
    }
    expect(
      recordSchema.safeParse({
        ...metadataRecord(),
        rights: { ...metadataRecord().rights, checkedAt: "not-a-date" },
      }).success,
    ).toBe(false);
  });
});

describe("canonical work identity", () => {
  it("reconciles Gutenberg comma-form author metadata with the existing natural-name record", () => {
    expect(normalizedAuthorName("Austen, Jane")).toBe(
      normalizedAuthorName("Jane Austen"),
    );
    expect(canonicalBookIdentity(metadataRecord())).toBe(
      canonicalBookIdentity({
        ...metadataRecord(),
        authors: [{ name: "Jane Austen" }],
      }),
    );
  });
  it("is stable across title punctuation, whitespace, Unicode normalization and author-list order", () => {
    const base = {
      ...metadataRecord(),
      title: " Café: a story! ",
      authors: [{ name: "Austen, Jane" }, { name: "QA second test author" }],
    };
    const equivalent = {
      ...base,
      title: "Cafe\u0301 — a story",
      authors: [...base.authors].reverse(),
    };
    expect(canonicalBookIdentity(base)).toBe(canonicalBookIdentity(equivalent));
    expect(canonicalBookIdentity(base)).toMatch(/^[a-f0-9]{64}$/);
  });

  it("keeps different original languages separate", () => {
    // A changed language here is a negative identity fixture, not a claimed translation.
    expect(canonicalBookIdentity(metadataRecord())).not.toBe(
      canonicalBookIdentity({ ...metadataRecord(), languageCode: "kk" }),
    );
  });

  it("honors an explicit curated work identity across external source editions", () => {
    const first = {
      ...metadataRecord(),
      canonicalKey: "qa:curated-work-identity",
    };
    expect(canonicalBookIdentity(first)).toBe(
      canonicalBookIdentity({ ...first, title: "Different source spelling" }),
    );
    expect(canonicalBookIdentity(first)).not.toBe(
      canonicalBookIdentity({ ...first, canonicalKey: "qa:different-work" }),
    );
  });
});

describe("cached-content path boundary", () => {
  it("resolves a namespaced relative file only inside the trusted source cache", () => {
    expect(validateCachedContentPath("gutenberg/pg1342.epub")).toBe(
      path.resolve("data/sources/files/gutenberg/pg1342.epub"),
    );
  });

  it.each([
    "../book.epub",
    "gutenberg/../../book.epub",
    "/etc/book.epub",
    "C:/private/book.epub",
    "gutenberg\\book.epub",
    "https://evil.example/book.epub",
    "gutenberg/%2e%2e/book.epub",
    "gutenberg//book.epub",
    "book.epub",
    "gutenberg/../book.epub",
  ])("rejects unsafe reference %s", (reference) => {
    expect(() => validateCachedContentPath(reference)).toThrow();
  });
});
