import "dotenv/config";
import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import { DOMParser } from "@xmldom/xmldom";
import type { Prisma } from "@prisma/client";
import { db } from "../src/lib/db";
import { verifiedFullBookIds } from "../src/lib/catalog";
import { retrieveFile } from "../src/lib/storage";
import { validateEpub } from "../src/lib/epub-validation";
import { validatePdf } from "../src/lib/pdf-validation";
import {
  inspectIllustratedCover,
  readIllustratedCoverRecords,
} from "./register-illustrated-covers";

type Proof = {
  bookId?: string;
  bookFileId?: string;
  fileSha256?: string;
  result?: string;
  verifiedAt?: string;
  pageCount?: number;
};
const normalize = (text: string) =>
  text
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
function xml(text: string) {
  return new DOMParser().parseFromString(text, "application/xml");
}
const elements = (document: ReturnType<typeof xml>, name: string) =>
  Array.from(document.getElementsByTagName("*")).filter(
    (element) => element.localName === name,
  );
function resolve(base: string, href: string) {
  return path.posix.normalize(
    path.posix.join(
      path.posix.dirname(base),
      decodeURIComponent(href.split("#")[0]),
    ),
  );
}
async function inspectEpub(bytes: Buffer) {
  await validateEpub(bytes);
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const read = async (entry: string) => {
    const value = zip.file(entry);
    if (!value) throw new Error(`Missing EPUB resource: ${entry}`);
    return value.async("string");
  };
  const container = xml(await read("META-INF/container.xml"));
  const opfPath = elements(container, "rootfile")[0]?.getAttribute("full-path");
  if (!opfPath) throw new Error("Missing package document");
  const opf = xml(await read(opfPath));
  const manifest = elements(opf, "item");
  const spine = elements(opf, "itemref");
  if (!spine.length) throw new Error("Empty EPUB spine");
  const texts: string[] = [];
  let textCharacters = 0;
  for (const ref of spine) {
    const item = manifest.find(
      (entry) => entry.getAttribute("id") === ref.getAttribute("idref"),
    );
    const href = item?.getAttribute("href");
    if (!href) throw new Error("Spine item missing from manifest");
    const resource = resolve(opfPath, href);
    const document = xml(await read(resource));
    const body = elements(document, "body")[0];
    if (!body) throw new Error(`Missing chapter body: ${resource}`);
    const text = (body.textContent ?? "").replace(/\s+/g, " ").trim();
    const illustrations =
      elements(document, "img").length + elements(document, "image").length;
    if (!text && !illustrations)
      throw new Error(`Empty chapter body: ${resource}`);
    textCharacters += text.length;
    if (text) texts.push(text);
  }
  if (textCharacters < 100)
    throw new Error("EPUB has no meaningful reading text");
  const nav = manifest.find((item) =>
    item.getAttribute("properties")?.split(/\s+/).includes("nav"),
  );
  const ncx = manifest.find(
    (item) => item.getAttribute("media-type") === "application/x-dtbncx+xml",
  );
  const navigation = nav ?? ncx;
  const navHref = navigation?.getAttribute("href");
  if (!navHref) throw new Error("Missing EPUB navigation document");
  const navPath = resolve(opfPath, navHref);
  const navDocument = xml(await read(navPath));
  const targets = nav
    ? elements(navDocument, "a").map((item) => item.getAttribute("href"))
    : elements(navDocument, "content").map((item) => item.getAttribute("src"));
  let internalTocTargets = 0;
  for (const href of targets) {
    if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href)) continue;
    const [resource, fragment] = href.split("#");
    const targetPath = resource ? resolve(navPath, resource) : navPath;
    const target = xml(await read(targetPath));
    if (
      fragment &&
      !Array.from(target.getElementsByTagName("*")).some(
        (item) => item.getAttribute("id") === decodeURIComponent(fragment),
      )
    )
      throw new Error(`Missing table-of-contents anchor: ${href}`);
    internalTocTargets++;
  }
  if (!internalTocTargets) throw new Error("Empty EPUB table of contents");
  return {
    spineItems: spine.length,
    internalTocTargets,
    textCharacters,
    firstTextSample: texts[0]?.slice(0, 100),
    lastTextSample: texts.at(-1)?.slice(-100),
    completenessDefinition:
      "Structure and current bytes checked; literary beginning/middle/ending validated by matching saved browser proof, not inferred from license tail.",
  };
}
function duplicateGroups<T>(rows: T[], key: (row: T) => string | null) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const value = key(row);
    if (value) groups.set(value, [...(groups.get(value) ?? []), row]);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}
async function inspectCovers() {
  const illustrated = await readIllustratedCoverRecords({ optional: true });
  type CoverRecord = {
    bookId: string;
    title: string;
    imageSha256: string;
    bookFileId: string;
    sourceEpubSha256: string;
    sourceManifestSha256: string;
    sourceManifest: string;
    archivePath: string;
    publicUrl: string;
    bytes: number;
    license: string;
  };
  const manifests: CoverRecord[] = [];
  for (const name of [
    "VERIFIED_COVERS_BATCH_20.json",
    "VERIFIED_COVERS_BATCH_30.json",
    "VERIFIED_COVERS_IMPORT.json",
    "VERIFIED_COVERS_READING_EXPANSION.json",
    "VERIFIED_COVERS_GUTENBERG.json",
  ]) {
    const report = JSON.parse(
      await readFile(path.join("docs", name), "utf8"),
    ) as { records: CoverRecord[] };
    manifests.push(...report.records);
  }
  const previous = JSON.parse(
    await readFile("docs/COVERS_AUDIT.json", "utf8"),
  ) as { imageRecords: { bookId: string; coverUrl: string; status: string }[] };
  const current = await db.book.findMany({
    where: { coverUrl: { not: null } },
    select: {
      id: true,
      title: true,
      coverUrl: true,
      sources: { select: { rawMetadata: true } },
      files: {
        select: {
          id: true,
          checksum: true,
          storageKey: true,
          rightsStatus: true,
          accessPolicy: true,
          rights: { select: { status: true } },
        },
      },
    },
  });
  const checks = [];
  for (const book of current.filter((book) => book.coverUrl)) {
    try {
      if (book.coverUrl!.startsWith("/illustrated-covers/")) {
        checks.push({
          bookId: book.id,
          title: book.title,
          ...(await inspectIllustratedCover(book, illustrated)),
          status: "PASS",
        });
        continue;
      }
      const record = manifests.find(
        (record) =>
          record.bookId === book.id && record.publicUrl === book.coverUrl,
      );
      const baseline = previous.imageRecords.find(
        (record) =>
          record.bookId === book.id &&
          record.coverUrl === book.coverUrl &&
          record.status === "VERIFIED_EDITION_COVER",
      );
      if (
        !record ||
        !baseline ||
        !record.license ||
        record.title !== book.title
      )
        throw new Error(
          "Current edition absent from prior verified cover manifests",
        );
      if (
        !/^\/verified-covers\/[a-f0-9]{64}\.(?:jpe?g|png|webp)$/.test(
          book.coverUrl!,
        )
      )
        throw new Error("Unexpected public cover path");
      const bytes = await readFile(path.join("public", book.coverUrl!));
      const checksum = createHash("sha256").update(bytes).digest("hex");
      if (checksum !== record.imageSha256 || bytes.length !== record.bytes)
        throw new Error(
          "Cover checksum/size differs from exact-edition evidence",
        );
      const verifiedSource = book.sources.some((source) => {
        const verification = (source.rawMetadata as Prisma.JsonObject | null)
          ?.coverVerification as Prisma.JsonObject | undefined;
        return (
          verification?.status === "VERIFIED_EDITION_COVER" &&
          verification.imageSha256 === checksum &&
          verification.publicUrl === book.coverUrl &&
          verification.bookFileId === record.bookFileId &&
          verification.sourceEpubSha256 === record.sourceEpubSha256 &&
          verification.sourceManifestSha256 === record.sourceManifestSha256
        );
      });
      if (!verifiedSource)
        throw new Error(
          "Current source coverVerification differs from saved edition evidence",
        );
      const editionFile = book.files.find(
        (file) =>
          file.id === record.bookFileId &&
          file.checksum === record.sourceEpubSha256 &&
          file.rightsStatus === "AUTHORIZED" &&
          file.accessPolicy === "AUTHENTICATED" &&
          file.rights?.status === "AUTHORIZED",
      );
      if (!editionFile)
        throw new Error("Cover edition no longer has its authorized book file");
      const sourceManifest = await readFile(record.sourceManifest);
      if (
        createHash("sha256").update(sourceManifest).digest("hex") !==
        record.sourceManifestSha256
      )
        throw new Error("Cover source manifest checksum mismatch");
      const epubBytes = await retrieveFile(editionFile.storageKey);
      if (
        createHash("sha256").update(epubBytes).digest("hex") !==
        record.sourceEpubSha256
      )
        throw new Error("Cover source EPUB checksum mismatch");
      const epub = await JSZip.loadAsync(epubBytes, { checkCRC32: true });
      const originalCover = await epub
        .file(record.archivePath)
        ?.async("nodebuffer");
      if (!originalCover || !originalCover.equals(bytes))
        throw new Error(
          "Public cover differs from the original edition artwork",
        );
      checks.push({
        bookId: book.id,
        title: book.title,
        sha256: checksum,
        bytes: bytes.length,
        kind: "VERIFIED_EDITION_COVER",
        status: "PASS",
      });
    } catch (error) {
      checks.push({
        bookId: book.id,
        title: book.title,
        status: "FAIL",
        error: error instanceof Error ? error.message : "Cover audit failed",
      });
    }
  }
  return {
    checkedAt: new Date().toISOString(),
    actualImageRecords: checks.length,
    passed: checks.filter((check) => check.status === "PASS").length,
    editionCoversPassed: checks.filter(
      (check) => check.kind === "VERIFIED_EDITION_COVER",
    ).length,
    illustratedCoversPassed: checks.filter(
      (check) => check.kind === "ILLUSTRATED_CATALOG_COVER",
    ).length,
    failed: checks.filter((check) => check.status === "FAIL"),
    downloads: 0,
    method:
      "Edition images are checked against the exact authorized EPUB. Illustrated catalog covers are checked against the separate KITAPHANA artwork manifest and its recorded provenance.",
    checks,
  };
}
async function main() {
  if (process.argv.includes("--covers-only")) {
    const report = JSON.parse(
      await readFile("docs/READING_INTEGRITY_AUDIT.json", "utf8"),
    );
    report.coverIntegrity = await inspectCovers();
    await writeFile(
      "docs/READING_INTEGRITY_AUDIT.json",
      JSON.stringify(report, null, 2) + "\n",
    );
    console.log(
      JSON.stringify({
        checked: report.coverIntegrity.actualImageRecords,
        passed: report.coverIntegrity.passed,
        editionCoversPassed: report.coverIntegrity.editionCoversPassed,
        illustratedCoversPassed: report.coverIntegrity.illustratedCoversPassed,
        failed: report.coverIntegrity.failed,
      }),
    );
    if (report.coverIntegrity.failed.length) process.exitCode = 1;
    return;
  }
  const ids = await verifiedFullBookIds();
  const proofs: Proof[] = [];
  for (const name of await readdir(".local/full-books-proof")) {
    if (name.endsWith(".json"))
      proofs.push(
        JSON.parse(
          await readFile(path.join(".local/full-books-proof", name), "utf8"),
        ) as Proof,
      );
  }
  for (const name of ["desktop", "mobile"]) {
    proofs.push(
      JSON.parse(
        await readFile(`.local/poetry-reader-proof-${name}.json`, "utf8"),
      ) as Proof,
    );
  }
  const books = await db.book.findMany({
    where: { id: { in: ids } },
    include: {
      sources: true,
      authors: { include: { author: true } },
      files: { include: { rights: true } },
    },
  });
  const results = [];
  for (const book of books) {
    try {
      const matched = book.sources.flatMap((source) => {
        const value = (source.rawMetadata as Prisma.JsonObject | null)
          ?.fullBookValidation as Prisma.JsonObject | undefined;
        return value?.status === "FULLY_READABLE" && Array.isArray(value.files)
          ? value.files
          : [];
      });
      const file = book.files.find(
        (file) =>
          file.rightsStatus === "AUTHORIZED" &&
          file.rights?.status === "AUTHORIZED" &&
          file.accessPolicy === "AUTHENTICATED" &&
          matched.some((proof) => {
            const entry = proof as Prisma.JsonObject;
            return (
              entry.bookFileId === file.id && entry.sha256 === file.checksum
            );
          }),
      );
      if (!file) throw new Error("No exact authorized verified file");
      const bytes = await retrieveFile(file.storageKey);
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      if (sha256 !== file.checksum || bytes.length !== file.fileSize)
        throw new Error("Byte checksum/size mismatch");
      const proof = proofs.find(
        (proof) =>
          proof.result === "PASS" &&
          proof.bookId === book.id &&
          proof.bookFileId === file.id &&
          proof.fileSha256 === sha256,
      );
      if (!proof) throw new Error("Missing exact current-file browser proof");
      const structure =
        file.format === "EPUB"
          ? await inspectEpub(bytes)
          : { pageCount: await validatePdf(bytes) };
      if ("pageCount" in structure && structure.pageCount !== proof.pageCount)
        throw new Error("PDF page count changed from browser proof");
      results.push({
        bookId: book.id,
        title: book.title,
        language: book.languageCode,
        fileId: file.id,
        format: file.format,
        sha256,
        bytes: bytes.length,
        status: "PASS",
        browserProofAt: proof.verifiedAt,
        ...structure,
      });
    } catch (error) {
      results.push({
        bookId: book.id,
        title: book.title,
        status: "FAIL",
        error:
          error instanceof Error ? error.message : "Integrity check failed",
      });
    }
  }
  const [catalog, sources, genres] = await Promise.all([
    db.book.findMany({
      select: {
        id: true,
        title: true,
        languageCode: true,
        isbn: true,
        importIdentity: true,
        visibility: true,
        authors: { select: { authorId: true } },
        files: { select: { checksum: true } },
      },
    }),
    db.bookSource.findMany({
      select: {
        bookId: true,
        provider: true,
        externalId: true,
        sourceUrl: true,
      },
    }),
    db.genre.findMany({ include: { _count: { select: { books: true } } } }),
  ]);
  const titleGroups = duplicateGroups(
    catalog,
    (book) =>
      `${normalize(book.title)}|${book.languageCode}|${book.authors
        .map((a) => a.authorId)
        .sort()
        .join(",")}`,
  );
  const sourceGroups = duplicateGroups(sources, (source) => {
    try {
      const url = new URL(source.sourceUrl);
      url.hash = "";
      url.searchParams.sort();
      return `${url.origin}${url.pathname.replace(/\/+$/, "")}${url.search}`;
    } catch {
      return null;
    }
  }).filter((group) => new Set(group.map((source) => source.bookId)).size > 1);
  const isbnGroups = duplicateGroups(
    catalog,
    (book) => book.isbn?.replace(/[^0-9X]/gi, "").toUpperCase() ?? null,
  );
  const summaryBook = (book: (typeof catalog)[number]) => ({
    id: book.id,
    title: book.title,
    language: book.languageCode,
    visibility: book.visibility,
    hasFile: book.files.length > 0,
  });
  const sameBytes = duplicateGroups(
    catalog.flatMap((book) =>
      book.files.map((file) => ({
        bookId: book.id,
        title: book.title,
        checksum: file.checksum,
      })),
    ),
    (row) => row.checksum,
  ).filter((group) => new Set(group.map((row) => row.bookId)).size > 1);
  const report = {
    checkedAt: new Date().toISOString(),
    readOnly: true,
    downloads: 0,
    browserRunsRepeated: 0,
    verifiedLogicalBooks: ids.length,
    currentFilesPassed: results.filter((result) => result.status === "PASS")
      .length,
    failed: results.filter((result) => result.status === "FAIL"),
    kazakhBooks: books.filter((book) => book.languageCode === "kk").length,
    fileChecks: results,
    duplicates: {
      exactNormalizedIsbnGroups: isbnGroups.map((group) =>
        group.map(summaryBook),
      ),
      crossBookIdenticalFileGroups: sameBytes,
      normalizedTitleAuthorLanguageGroupCount: titleGroups.length,
      normalizedTitleAuthorLanguageCandidates: titleGroups
        .slice(0, 50)
        .map((group) => group.map(summaryBook)),
      sameSourceUrlAcrossBooks: sourceGroups.slice(0, 30),
      sameSourceUrlGroupCount: sourceGroups.length,
      sourceUrlIdentity:
        "Preserves query parameters, including Wikisource oldid revision; tracking/edition identity is not guessed from title alone.",
      conclusion:
        "Title matches are candidates only: different editions, source revisions, translations and legacy poetry records must not be deleted or merged without identity proof and migration of user data. Exact source/provider identity and raw ISBN are already unique in schema.",
    },
    duplicateLocalizedGenres: (["name", "nameRu", "nameEn"] as const).flatMap(
      (field) =>
        duplicateGroups(genres, (genre) =>
          genre[field] ? normalize(genre[field]!) : null,
        ).map((group) => ({
          field,
          entries: group.map((genre) => ({
            id: genre.id,
            slug: genre.slug,
            name: genre[field],
            bookCount: genre._count.books,
          })),
        })),
    ),
    coverIntegrity: await inspectCovers(),
  };
  await writeFile(
    "docs/READING_INTEGRITY_AUDIT.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(
    JSON.stringify({
      verifiedLogicalBooks: ids.length,
      passed: report.currentFilesPassed,
      failed: report.failed,
      normalizedTitleGroups: titleGroups.length,
      sameFileGroups: sameBytes.length,
      sameSourceUrlGroups: sourceGroups.length,
      isbnGroups: isbnGroups.length,
      duplicateLocalizedGenreGroups: report.duplicateLocalizedGenres.length,
    }),
  );
  if (report.failed.length || report.coverIntegrity.failed.length)
    process.exitCode = 1;
}
main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : "Audit failed");
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
