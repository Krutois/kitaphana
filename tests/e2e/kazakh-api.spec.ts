import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import { DOMParser } from "@xmldom/xmldom";
import { createFixtureUser, deleteFixtureUser, qaDatabase } from "./fixtures";
import { kazakhManifest, normalizedText } from "./kazakh-data";

test.afterAll(async () => qaDatabase.$disconnect());

test("approved Kazakh works have genuine source attribution, unchanged complete EPUB files and authorized delivery", async ({
  request,
}) => {
  test.setTimeout(180_000);
  const manifest = await kazakhManifest();
  const records = manifest.records.filter(
    (record) => record.rights.status === "AUTHORIZED" && record.files.length,
  );
  expect(records.length).toBeGreaterThanOrEqual(20);
  expect(new Set(records.map((record) => record.externalId)).size).toBe(
    records.length,
  );
  const user = await createFixtureUser(request);
  try {
    const failures: string[] = [];
    let allText = "";
    for (const record of records) {
      expect(record.languageCode).toBe("kk");
      const source = await qaDatabase.bookSource.findUniqueOrThrow({
        where: {
          provider_externalId: {
            provider: manifest.provider,
            externalId: record.externalId,
          },
        },
        select: {
          sourceUrl: true,
          book: {
            select: { id: true, title: true, slug: true, languageCode: true },
          },
        },
      });
      if (
        source.book.title !== record.title ||
        source.book.languageCode !== "kk"
      )
        failures.push(`${record.externalId}: source bibliographic mismatch`);
      const detail = await request.get(`/api/books/${source.book.slug}`);
      expect(detail.ok()).toBe(true);
      const book = (await detail.json()).data;
      await detail.dispose();
      expect(book.readingAvailability).toBe("AVAILABLE");
      expect(
        book.sources.some(
          (item: { sourceUrl: string }) => item.sourceUrl === record.sourceUrl,
        ),
      ).toBe(true);
      expect(JSON.stringify(book)).not.toMatch(
        /storageKey|workerToken|contentFile/,
      );
      const original = record.files.find((file) => file.format === "EPUB");
      expect(
        original,
        `${record.title}: an approved EPUB is required`,
      ).toBeTruthy();
      const localBytes = await readFile(
        `data/sources/files/${original!.contentFile}`,
      );
      expect(createHash("sha256").update(localBytes).digest("hex")).toBe(
        original!.sha256,
      );
      const file = book.files.find(
        (item: { format: string }) => item.format === "EPUB",
      );
      const delivered = await request.get(`/api/files/${file.id}`);
      expect(delivered.ok()).toBe(true);
      expect(
        createHash("sha256")
          .update(await delivered.body())
          .digest("hex"),
      ).toBe(original!.sha256);
      await delivered.dispose();
      const zip = await JSZip.loadAsync(localBytes);
      const sourceTextFile = String(record.rawMetadata?.sourceTextFile ?? "");
      expect(sourceTextFile).toMatch(
        /^data\/sources\/files\/kazakh-wikisource\//,
      );
      const sourceText = await readFile(sourceTextFile, "utf8");
      expect(createHash("sha256").update(sourceText).digest("hex")).toBe(
        record.rawMetadata?.sourceTextSha256,
      );
      expect(record.rawMetadata?.sourceRevisionId).toBeTruthy();
      expect(record.rawMetadata?.workType).toBe("poem");
      const workEntry = Object.values(zip.files).find((entry) =>
        /(?:^|\/)work\.xhtml$/i.test(entry.name),
      );
      expect(workEntry, `${record.title}: full work document`).toBeTruthy();
      const work = new DOMParser().parseFromString(
        await workEntry!.async("string"),
        "application/xhtml+xml",
      );
      const stanzas = Array.from(work.getElementsByTagName("p")).filter(
        (paragraph) =>
          paragraph.getAttribute("class")?.split(/\s+/).includes("stanza"),
      );
      const readNode = (node: Node): string =>
        node.nodeType === 3 || node.nodeType === 4
          ? (node.nodeValue ?? "")
          : node.nodeName.toLowerCase() === "br"
            ? "\n"
            : Array.from(node.childNodes)
                .map((child) => readNode(child as unknown as Node))
                .join("");
      const workText = stanzas
        .map((stanza) => readNode(stanza as unknown as Node))
        .join("\n\n");
      expect(
        normalizedText(workText),
        `${record.title}: no missing or invented work text`,
      ).toBe(normalizedText(sourceText));
      expect(stanzas.length).toBe(record.rawMetadata?.sourceStanzaCount);
      expect(normalizedText(workText)).toContain(
        normalizedText(String(record.rawMetadata?.sourceFirstLine)),
      );
      expect(normalizedText(workText)).toContain(
        normalizedText(String(record.rawMetadata?.sourceLastLine)),
      );
      const texts = await Promise.all(
        Object.values(zip.files)
          .filter((entry) => /\.xhtml$/i.test(entry.name))
          .map((entry) => entry.async("string")),
      );
      const documentText = texts.join("\n");
      allText += documentText;
      expect(documentText).not.toMatch(
        /lorem ipsum|test fixture|демонстрационный текст/i,
      );
      expect(documentText).toContain(record.title.replaceAll("&", "&amp;"));
    }
    expect(failures).toEqual([]);
    const sourceGlyphs = [..."ӘҒҚҢӨҰҮҺІ"].filter((letter) =>
      allText.toLocaleUpperCase("kk").includes(letter),
    );
    console.log("KAZAKH_GLYPHS_PRESENT_IN_SOURCE", sourceGlyphs.join(""));
    expect(sourceGlyphs.length).toBeGreaterThanOrEqual(7);
  } finally {
    await deleteFixtureUser(user.id);
  }
});

test("existing Kazakh entries without approved files remain metadata-only and are denied reader access", async ({
  request,
}) => {
  const user = await createFixtureUser(request);
  try {
    const books = await qaDatabase.book.findMany({
      where: {
        languageCode: "kk",
        visibility: "PUBLISHED",
        readingAvailability: "METADATA_ONLY",
        sources: { some: { provider: "KAZAKH_VERIFIED" } },
      },
      take: 12,
      select: { id: true, slug: true },
    });
    expect(books.length).toBeGreaterThan(0);
    for (const book of books) {
      const detail = (
        await (await request.get(`/api/books/${book.slug}`)).json()
      ).data;
      expect(detail.readingAvailability).toBe("METADATA_ONLY");
      expect(detail.files).toHaveLength(0);
      expect((await request.get(`/api/reader/${book.id}`)).status()).toBe(403);
    }
  } finally {
    await deleteFixtureUser(user.id);
  }
});
