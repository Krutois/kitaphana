/**
 * Isolated validator fixtures. Bibliographic title/author/source are real, but the
 * rights assessment and digest below are synthetic test inputs. They are never
 * passed to production imports or written to the application database.
 */
export function metadataRecord() {
  return {
    externalId: "1342",
    sourceUrl: "https://www.gutenberg.org/ebooks/1342",
    title: "Pride and Prejudice",
    authors: [{ name: "Austen, Jane", birthYear: 1775, deathYear: 1817 }],
    languageCode: "en",
    publicationYear: null,
    rights: {
      status: "METADATA_ONLY" as const,
      license:
        "TEST FIXTURE: metadata only; no text distribution permission asserted",
      jurisdiction: "TEST FIXTURE; no distribution decision",
      evidenceUrl: "https://www.gutenberg.org/ebooks/1342",
      notes: "Synthetic validation assessment; never imported.",
      checkedAt: "2026-11-12T00:00:00Z",
    },
  };
}

export function metadataManifest() {
  return {
    version: 1 as const,
    provider: "GUTENBERG" as const,
    generatedAt: "2026-11-12T00:00:00Z",
    metadataLicense: "TEST FIXTURE: bibliographic validator snapshot only",
    records: [metadataRecord()],
  };
}

export function approvedRecord() {
  return {
    ...metadataRecord(),
    rights: {
      ...metadataRecord().rights,
      status: "AUTHORIZED" as const,
      license:
        "TEST FIXTURE: synthetic approval, not an actual distribution decision",
    },
    files: [
      {
        format: "EPUB" as const,
        url: "https://www.gutenberg.org/ebooks/1342.epub3.images",
        sha256: "a".repeat(64),
        mimeType: "application/epub+zip" as const,
        contentFile: "gutenberg/pg1342.epub",
      },
    ],
  };
}
