import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import { DOMParser } from "@xmldom/xmldom";
import { expect, it } from "vitest";
import {
  manifestSchema,
  readCachedContent,
} from "../../src/lib/imports/manifest";
import { validateEpub } from "../../src/lib/epub-validation";

const snapshot =
  "data/sources/snapshots/kazakh-expansion/857e7bcf2acde0aeb4ef827559708563b187bda2b87fc11144a1e708352c1cbc.json";
const digest = (value: Buffer | string) =>
  createHash("sha256").update(value).digest("hex");
const normalized = (value: string) => value.replace(/\s+/g, " ").trim();

it("all 46 acquired Kazakh stories retain their complete source text, chapter targets and attribution", async () => {
  const manifest = manifestSchema.parse(
    JSON.parse(await readFile(snapshot, "utf8")),
  );
  expect(manifest.records).toHaveLength(1);
  const record = manifest.records[0];
  const metadata = record.rawMetadata as Record<string, unknown>;
  expect(record.authors.map((author) => author.name)).toEqual([
    "Ыбырай Алтынсарин",
  ]);
  expect(record.languageCode).toBe("kk");
  expect(record.rights.licenseUrl).toBe(
    "https://creativecommons.org/licenses/by-sa/4.0/",
  );
  const chapters = JSON.parse(
    await readFile(String(metadata.sourceChaptersFile), "utf8"),
  ) as {
    title: string;
    href: string;
    text: string;
    sourceTextSha256: string;
    sourceUrl: string;
    revisionId: number;
    historyUrl: string;
  }[];
  expect(chapters).toHaveLength(46);
  expect(new Set(chapters.map((chapter) => chapter.href)).size).toBe(46);
  const file = record.files[0];
  const bytes = await readCachedContent(file.contentFile);
  expect(digest(bytes)).toBe(file.sha256);
  await validateEpub(bytes);
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const navigation = await zip.file("EPUB/nav.xhtml")!.async("string");
  const attribution = await zip.file("EPUB/license.xhtml")!.async("string");
  for (const chapter of chapters) {
    expect(digest(chapter.text)).toBe(chapter.sourceTextSha256);
    expect(chapter.sourceUrl).toBe(
      `https://wikisource.org/w/index.php?oldid=${chapter.revisionId}`,
    );
    const content = await zip
      .file(path.posix.join("EPUB", chapter.href))!
      .async("string");
    const document = new DOMParser().parseFromString(
      content.replaceAll("<br/>", "\n"),
      "application/xml",
    );
    const section = Array.from(document.getElementsByTagName("section")).find(
      (element) => element.getAttribute("id") === "work-source",
    );
    expect(section, chapter.title).toBeDefined();
    // XHTML paragraph boundaries do not themselves contribute textContent whitespace.
    const text = Array.from(section!.getElementsByTagName("p"))
      .map((paragraph) => paragraph.textContent ?? "")
      .join("\n\n");
    expect(normalized(text), chapter.title).toBe(normalized(chapter.text));
    expect(navigation).toContain(`href="${chapter.href}"`);
    expect(attribution).toContain(chapter.sourceUrl);
    expect(attribution).toContain(chapter.sourceTextSha256);
    expect(attribution).toContain(`Revision ${chapter.revisionId}`);
  }
});

it("the complete Qamar Sulu transcription retains all 943 paragraphs and its original ending", async () => {
  const filename =
    "data/sources/snapshots/kazakh-expansion/b9b2e4193e52726576b836270b6b61ba67e78513153da511c837313c0f2ee0e7.json";
  const manifest = manifestSchema.parse(
    JSON.parse(await readFile(filename, "utf8")),
  );
  const record = manifest.records[0];
  const metadata = record.rawMetadata as Record<string, unknown>;
  const source = await readFile(String(metadata.sourceTextFile), "utf8");
  const validation = metadata.fullBookValidation as Record<string, unknown>;
  expect(digest(source)).toBe(validation.sourceTextSha256);
  const file = record.files[0];
  const bytes = await readCachedContent(file.contentFile);
  expect(digest(bytes)).toBe(file.sha256);
  await validateEpub(bytes);
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const content = await zip.file("EPUB/work.xhtml")!.async("string");
  const document = new DOMParser().parseFromString(
    content.replaceAll("<br/>", "\n"),
    "application/xml",
  );
  const section = Array.from(document.getElementsByTagName("section")).find(
    (element) => element.getAttribute("id") === "work-source",
  )!;
  const paragraphs = Array.from(section.getElementsByTagName("p"));
  expect(paragraphs).toHaveLength(943);
  expect(
    paragraphs.map((paragraph) => paragraph.textContent).join("\n\n"),
  ).toBe(source);
  expect(source.startsWith("Жіңішке сымға тартқан әні қандай.")).toBe(true);
  expect(source.endsWith("Жұма күні екінді уақыт еді.")).toBe(true);
  expect(validation.chapterCount).toBe(1);
});
