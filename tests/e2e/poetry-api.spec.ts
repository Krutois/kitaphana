import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import JSZip from "jszip";
import { Prisma } from "@prisma/client";
import { loadManifest } from "../../src/lib/imports/manifest";
import { upsertImportRecord } from "../../src/lib/imports/service";
import {
  compilePoetryCollection,
  poetryIdentity,
  type PoetryCollectionMetadata,
} from "../../src/lib/imports/poetry";
import { db } from "../../src/lib/db";
import {
  createFixtureUser,
  deleteFixtureUser,
  mutationHeaders,
  qaDatabase,
} from "./fixtures";

const pinned =
  "data/sources/snapshots/kazakh-reading/b8d7d1ae3a8b3150dedf58abee8928883e152659e3fc25a3c4ce1d3c7b011a4f.json";
const sha = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");

async function abaiCollection() {
  const rows = await qaDatabase.bookSource.findMany({
    where: { rawMetadata: { path: ["workType"], equals: "poetry_collection" } },
    include: {
      book: {
        include: {
          authors: { include: { author: true } },
          files: { include: { rights: true }, orderBy: { uploadedAt: "desc" } },
        },
      },
    },
  });
  const source = rows.find(
    (row) =>
      (
        (row.rawMetadata as Prisma.JsonObject)
          ?.poetryCollection as Prisma.JsonObject
      )?.authorName === "Абай Құнанбайұлы",
  );
  expect(
    source,
    "The actual Abai collection must have been consolidated before QA",
  ).toBeTruthy();
  return {
    source: source!,
    poetry: (source!.rawMetadata as Prisma.JsonObject)
      .poetryCollection as unknown as PoetryCollectionMetadata,
  };
}

function unescapeXml(text: string) {
  return text.replace(
    /&(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi,
    (entity) => {
      const named: Record<string, string> = {
        "&amp;": "&",
        "&lt;": "<",
        "&gt;": ">",
        "&quot;": '"',
        "&apos;": "'",
      };
      return (
        named[entity] ??
        String.fromCodePoint(
          parseInt(
            entity.slice(entity[2] === "x" ? 3 : 2, -1),
            entity[2] === "x" ? 16 : 10,
          ),
        )
      );
    },
  );
}

test.afterAll(async () => {
  await qaDatabase.$disconnect();
  await db.$disconnect();
});

test("the real Abai EPUB preserves all 23 pinned source poems, stanza order, rights and legacy mappings", async ({
  request,
}) => {
  test.setTimeout(120000);
  const user = await createFixtureUser(request);
  try {
    const { source, poetry } = await abaiCollection();
    expect(poetry.selection).toBe(true);
    expect(poetry.completeAgainstEdition).toBe(false);
    expect(poetry.verifiedPoemCount).toBe(23);
    expect(poetry.poems).toHaveLength(23);
    expect(poetry.poems.map((poem) => poem.position)).toEqual(
      Array.from({ length: 23 }, (_, index) => index),
    );
    expect(
      new Set(poetry.poems.map((poem) => poem.sourceTextSha256)).size,
    ).toBe(23);
    expect(source.book.authors.map((link) => link.author.name)).toEqual([
      "Абай Құнанбайұлы",
    ]);
    const file = source.book.files.find(
      (candidate) =>
        candidate.format === "EPUB" &&
        candidate.rightsStatus === "AUTHORIZED" &&
        candidate.rights?.status === "AUTHORIZED",
    );
    expect(file).toBeTruthy();
    const delivered = await request.get(`/api/files/${file!.id}`);
    expect(delivered.status()).toBe(200);
    const bytes = await delivered.body();
    expect(sha(bytes)).toBe(file!.checksum);
    const zip = await JSZip.loadAsync(bytes);
    const nav = await zip.file("EPUB/nav.xhtml")!.async("string");
    const attribution = await zip.file("EPUB/license.xhtml")!.async("string");
    const navEntries = [
      ...nav.matchAll(/<li><a href="([^"]+)">([^<]+)<\/a><\/li>/g),
    ].map((match) => ({
      href: unescapeXml(match[1]),
      title: unescapeXml(match[2]),
    }));
    expect(navEntries.slice(0, 23)).toEqual(
      poetry.poems.map(({ href, title }) => ({ href, title })),
    );
    const { manifest } = await loadManifest("KAZAKH_VERIFIED", pinned);
    const originals = manifest.records.filter(
      (record) => record.authors[0].name === "Абай Құнанбайұлы",
    );
    for (const poem of poetry.poems) {
      const original = originals.find(
        (record) => record.externalId === poem.externalId,
      );
      expect(original, poem.title).toBeTruthy();
      const raw = original!.rawMetadata as Prisma.JsonObject;
      const sourceText = await readFile(String(raw.sourceTextFile), "utf8");
      expect(sha(sourceText)).toBe(poem.sourceTextSha256);
      expect(poem.originalText).toBe(sourceText);
      expect(poem.sourceUrl).toBe(original!.sourceUrl);
      expect(original!.rights.status).toBe("AUTHORIZED");
      const chapter = await zip.file(`EPUB/${poem.href}`)!.async("string");
      expect(chapter + attribution, poem.title).toContain(original!.sourceUrl);
      if (original!.rights.licenseUrl)
        expect(chapter + attribution).toContain(original!.rights.licenseUrl);
      expect(typeof raw.contributorHistoryUrl).toBe("string");
      expect(unescapeXml(chapter + attribution)).toContain(
        String(raw.contributorHistoryUrl),
      );
      const literary =
        /<section id="work-source" class="poem">([\s\S]*?)<\/section>/.exec(
          chapter,
        )?.[1];
      expect(literary, poem.title).toBeTruthy();
      const stanzas = [
        ...literary!.matchAll(/<p class="stanza">([\s\S]*?)<\/p>/g),
      ].map((match) => unescapeXml(match[1].replace(/<br\s*\/>/g, "\n")));
      expect(stanzas.join("\n\n"), poem.title).toBe(
        sourceText.replace(/\r\n/g, "\n"),
      );
      const legacy = await qaDatabase.bookSource.findUniqueOrThrow({
        where: {
          provider_externalId: {
            provider: "KAZAKH_VERIFIED",
            externalId: poem.externalId,
          },
        },
      });
      expect(legacy.bookId).toBe(poem.legacyBookId);
      const membership = (legacy.rawMetadata as Prisma.JsonObject)
        .poetryMembership as Prisma.JsonObject;
      expect(membership.collectionBookId).toBe(source.bookId);
      expect(membership.sectionHref).toBe(poem.href);
      expect(membership.position).toBe(poem.position);
    }
    const union = poetry.poems
      .map((poem) => poem.originalText)
      .join("\n")
      .toLowerCase();
    for (const letter of "әғқңөұүһі") expect(union).toContain(letter);
    await writeFile(
      ".local/poetry-api-proof.json",
      JSON.stringify(
        {
          checkedAt: new Date().toISOString(),
          bookId: source.bookId,
          bookFileId: file!.id,
          sha256: file!.checksum,
          verifiedPoems: 23,
          completePinnedTextMatches: 23,
          result: "PASS",
        },
        null,
        2,
      ),
    );
  } finally {
    await deleteFixtureUser(user.id);
  }
});

test("a future retry groups the same poems without creating cards, files or losing a reader's legacy data", async ({
  request,
}) => {
  test.setTimeout(120000);
  const user = await createFixtureUser(request);
  try {
    const { source, poetry } = await abaiCollection();
    const legacy = poetry.poems[0];
    const file = await qaDatabase.bookFile.findFirstOrThrow({
      where: { bookId: legacy.legacyBookId, format: "EPUB" },
    });
    await qaDatabase.favorite.create({
      data: { userId: user.id, bookId: legacy.legacyBookId! },
    });
    await qaDatabase.libraryEntry.create({
      data: {
        userId: user.id,
        bookId: legacy.legacyBookId!,
        status: "READING",
      },
    });
    const cfi = "epubcfi(/6/2[work]!/4/2/1:0)";
    await qaDatabase.readingProgress.create({
      data: {
        userId: user.id,
        bookId: legacy.legacyBookId!,
        bookFileId: file.id,
        locationType: "EPUB_CFI",
        epubCfi: cfi,
        progressPercent: 0,
      },
    });
    const bookmark = await qaDatabase.bookmark.create({
      data: {
        userId: user.id,
        bookId: legacy.legacyBookId!,
        bookFileId: file.id,
        epubCfi: cfi,
        label: "QA legacy bookmark",
      },
    });
    const beforeFiles = await qaDatabase.bookFile.findMany({
      where: { bookId: source.bookId },
      select: { id: true, checksum: true },
    });
    const { manifest } = await loadManifest("KAZAKH_VERIFIED", pinned);
    const original = manifest.records.find(
      (record) => record.externalId === legacy.externalId,
    )!;
    const retried = await upsertImportRecord(
      manifest,
      original,
      "APPROVED_CONTENT",
    );
    expect(retried).toEqual({ bookId: source.bookId, duplicate: true });
    expect(
      await qaDatabase.bookFile.findMany({
        where: { bookId: source.bookId },
        select: { id: true, checksum: true },
      }),
    ).toEqual(beforeFiles);
    const after = await abaiCollection();
    expect(after.poetry.poems.map((poem) => poem.sourceTextSha256)).toEqual(
      poetry.poems.map((poem) => poem.sourceTextSha256),
    );
    expect(
      await qaDatabase.favorite.count({
        where: { userId: user.id, bookId: legacy.legacyBookId },
      }),
    ).toBe(1);
    expect(
      await qaDatabase.bookmark.findUnique({ where: { id: bookmark.id } }),
    ).toMatchObject({
      epubCfi: cfi,
      bookFileId: file.id,
      bookId: legacy.legacyBookId,
    });
    const progress = (
      await (await request.get(`/api/progress/${legacy.legacyBookId}`)).json()
    ).data;
    expect(progress.epubCfi).toBe(cfi);
    expect((await request.get(`/api/files/${file.id}`)).status()).toBe(200);
  } finally {
    await deleteFixtureUser(user.id);
  }
});

test("unverified editions, translated identities and mixed authors fail closed before a poetry import", async () => {
  const { manifest } = await loadManifest("KAZAKH_VERIFIED", pinned);
  const original = manifest.records.find(
    (record) => record.authors[0].name === "Абай Құнанбайұлы",
  )!;
  const unknown = {
    ...original,
    sourceUrl: "https://example.test/unverified-poem",
    rawMetadata: { workType: "poem" },
  };
  expect(() => poetryIdentity(manifest.provider, unknown)).toThrow(
    /verified source edition/i,
  );
  const translated = {
    ...original,
    rawMetadata: {
      ...(original.rawMetadata as Prisma.JsonObject),
      translation: true,
    },
  };
  expect(() => poetryIdentity(manifest.provider, translated)).toThrow(
    /Translations/,
  );
  const altynsarin = manifest.records.find(
    (record) => record.authors[0].name === "Ыбырай Алтынсарин",
  )!;
  for (const forgedAuthor of [
    altynsarin.authors[0],
    { name: "QA forged single-author identity" },
  ]) {
    let failure: unknown;
    try {
      poetryIdentity(manifest.provider, {
        ...original,
        authors: [forgedAuthor],
      });
    } catch (error) {
      failure = error;
    }
    expect(failure).toMatchObject({
      code: "POETRY_AUTHOR_ATTESTATION_MISMATCH",
    });
  }
  await expect(
    compilePoetryCollection(manifest, [original, altynsarin], undefined),
  ).rejects.toMatchObject({ code: "POETRY_EDITION_MISMATCH" });
  await expect(
    upsertImportRecord(manifest, original, "METADATA"),
  ).rejects.toMatchObject({ code: "POETRY_COLLECTION_CONTENT_REQUIRED" });
});

test("anonymous readers cannot obtain the collection or its legacy files", async ({
  request,
}) => {
  const { source, poetry } = await abaiCollection();
  const file = source.book.files.find(
    (candidate) => candidate.format === "EPUB",
  )!;
  expect((await request.get(`/api/files/${file.id}`)).status()).toBe(401);
  const legacy = await qaDatabase.bookFile.findFirstOrThrow({
    where: { bookId: poetry.poems[0].legacyBookId, format: "EPUB" },
  });
  expect((await request.get(`/api/files/${legacy.id}`)).status()).toBe(401);
  expect(
    (
      await request.put(`/api/progress/${source.bookId}`, {
        headers: mutationHeaders,
        data: {},
      })
    ).status(),
  ).toBe(401);
});
