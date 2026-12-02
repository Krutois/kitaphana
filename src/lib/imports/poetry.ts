import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import type { Prisma } from "@prisma/client";
import { db } from "../db";
import { ApiError } from "../security";
import { validateEpub } from "../epub-validation";
import {
  normalizedAuthorName,
  readCachedContent,
  recordSchema,
  manifestSchema,
  type ImportManifest,
  type ImportRecord,
  type Mode,
} from "./manifest";

type Json = Record<string, unknown>;
type PoetryClient = Pick<
  Prisma.TransactionClient,
  "bookSource" | "book" | "$executeRaw"
>;
type PoetryAlias = {
  provider: string;
  externalId: string;
  title: string;
  sourceUrl: string;
  sourceTextSha256: string;
  record: ImportRecord;
  legacyBookId?: string;
  legacySlug?: string;
};
export type PoetrySection = {
  provider: string;
  externalId: string;
  title: string;
  position: number;
  href: string;
  sourceUrl: string;
  contributorHistoryUrl?: string;
  sourceRevisionId?: number;
  sourceTextSha256: string;
  originalText: string;
  record: ImportRecord;
  legacyBookId?: string;
  legacySlug?: string;
  aliases?: PoetryAlias[];
};
export type PoetryCollectionMetadata = {
  version: 1;
  generatorVersion: 2;
  key: string;
  authorName: string;
  languageCode: string;
  sourceEdition: string;
  selection: true;
  completeAgainstEdition: false;
  verifiedPoemCount: number;
  readerValidationStatus: "SOURCE_VERIFIED" | "FULLY_READABLE";
  poems: PoetrySection[];
};
type SaveCollection = (
  manifest: ImportManifest,
  record: ImportRecord,
  mode: Mode,
  transaction: Prisma.TransactionClient,
) => Promise<{ bookId: string; duplicate: boolean }>;
const digest = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
function canonicalJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, child]) => child !== undefined)
        .sort(([a], [b]) => a.localeCompare(b, "en"))
        .map(([key, child]) => [key, canonicalJson(child)]),
    );
  return value;
}
export const poetryRecordFingerprint = (record: ImportRecord) =>
  digest(JSON.stringify(canonicalJson(record)));
const metadata = (record: ImportRecord) => (record.rawMetadata ?? {}) as Json;
const escapeXml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const pinnedAuthorManifest =
  "b8d7d1ae3a8b3150dedf58abee8928883e152659e3fc25a3c4ce1d3c7b011a4f";
const authorshipManifests = new Map<string, ImportManifest>();
function authorAttestation(
  provider: string,
  record: ImportRecord,
  knownWikisource: boolean,
) {
  const raw = metadata(record);
  const supplied = raw.poetryAuthorshipEvidence as Json | undefined;
  const filename =
    supplied?.manifestFile ??
    (knownWikisource
      ? `data/sources/snapshots/kazakh-reading/${pinnedAuthorManifest}.json`
      : undefined);
  const checksum =
    supplied?.manifestSha256 ??
    (knownWikisource ? pinnedAuthorManifest : undefined);
  if (
    typeof filename !== "string" ||
    typeof checksum !== "string" ||
    !/^[a-f0-9]{64}$/.test(checksum)
  )
    throw new ApiError(
      400,
      "POETRY_AUTHOR_ATTESTATION_REQUIRED",
      "A separately pinned acquisition manifest must attest the poem's author and source identity.",
    );
  let evidence = authorshipManifests.get(checksum);
  if (!evidence) {
    const base = realpathSync(path.resolve("data/sources"));
    const actual = realpathSync(
      /* turbopackIgnore: true */ path.resolve(filename),
    );
    if (
      !actual.startsWith(base + path.sep) ||
      !actual.endsWith(".json") ||
      statSync(actual).size > 20 * 1024 * 1024
    )
      throw new ApiError(
        400,
        "POETRY_AUTHOR_ATTESTATION_INVALID",
        "Authorship evidence must be a bounded immutable local source manifest.",
      );
    const bytes = readFileSync(/* turbopackIgnore: true */ actual);
    if (digest(bytes) !== checksum)
      throw new ApiError(
        400,
        "POETRY_AUTHOR_ATTESTATION_INVALID",
        "Authorship acquisition evidence checksum differs.",
      );
    const parsed = manifestSchema.safeParse(JSON.parse(bytes.toString("utf8")));
    if (!parsed.success)
      throw new ApiError(
        400,
        "POETRY_AUTHOR_ATTESTATION_INVALID",
        "Authorship evidence is not a valid reviewed source manifest.",
      );
    evidence = parsed.data;
    authorshipManifests.set(checksum, evidence);
  }
  // A cached attestation is still bound to its provider namespace.
  if (evidence.provider !== provider)
    throw new ApiError(
      400,
      "POETRY_AUTHOR_ATTESTATION_INVALID",
      "Authorship evidence provider differs.",
    );
  const expected = evidence.records.find(
    (candidate) => candidate.externalId === record.externalId,
  );
  const expectedRaw = expected ? metadata(expected) : undefined;
  if (
    !expected ||
    expected.authors.length !== 1 ||
    normalizedAuthorName(expected.authors[0].name) !==
      normalizedAuthorName(record.authors[0].name) ||
    expected.title !== record.title ||
    expected.languageCode !== record.languageCode ||
    expected.sourceUrl !== record.sourceUrl ||
    expectedRaw?.sourcePageId !== raw.sourcePageId ||
    expectedRaw?.sourceRevisionId !== raw.sourceRevisionId ||
    expectedRaw?.sourceTextSha256 !== raw.sourceTextSha256
  )
    throw new ApiError(
      400,
      "POETRY_AUTHOR_ATTESTATION_MISMATCH",
      "The single author, title, language and source revision/text do not match the independently pinned acquisition evidence.",
    );
  if (!knownWikisource) {
    const expectedEdition = expectedRaw?.poetrySourceEdition as
      Json | undefined;
    const suppliedEdition = raw.poetrySourceEdition as Json | undefined;
    if (
      !expectedEdition ||
      expectedEdition.key !== suppliedEdition?.key ||
      expectedEdition.label !== suppliedEdition?.label ||
      expectedEdition.authorVerified !== true
    )
      throw new ApiError(
        400,
        "POETRY_EDITION_ATTESTATION_MISMATCH",
        "The reviewed source edition must also match the immutable acquisition evidence.",
      );
  }
}

export function isIndividualPoem(record: ImportRecord) {
  const raw = metadata(record);
  return raw.workType === "poem" || raw.recordLevel === "poem";
}

export function poetryIdentity(provider: string, record: ImportRecord) {
  if (record.authors.length !== 1 || !isIndividualPoem(record))
    throw new ApiError(
      400,
      "POETRY_AUTHOR_REQUIRED",
      "An individual poem requires exactly one verified author.",
    );
  const raw = metadata(record);
  const explicit = raw.poetrySourceEdition as Json | undefined;
  const knownWikisource =
    new URL(record.sourceUrl).hostname === "wikisource.org" &&
    raw.originalFormat === "MediaWiki poem/plain text" &&
    Number.isSafeInteger(raw.sourceRevisionId) &&
    Number.isSafeInteger(raw.sourcePageId);
  if (
    !knownWikisource &&
    !(
      typeof explicit?.key === "string" &&
      typeof explicit.label === "string" &&
      explicit.authorVerified === true
    )
  )
    throw new ApiError(
      400,
      "POETRY_EDITION_REQUIRED",
      "A poem needs a verified source edition; unknown editions cannot be silently combined.",
    );
  authorAttestation(provider, record, knownWikisource);
  if (
    raw.translation ||
    (typeof raw.originalLanguage === "string" &&
      raw.originalLanguage !== record.languageCode)
  )
    throw new ApiError(
      400,
      "POETRY_TRANSLATION_REVIEW_REQUIRED",
      "Translations require a separately identified and reviewed collection.",
    );
  const edition = knownWikisource
    ? "wikisource-original-transcription-cc-by-sa-4"
    : String(explicit!.key);
  const sourceEdition = knownWikisource
    ? "Wikisource: қазақша түпнұсқа транскрипцияларының тексерілген таңдауы; әр өлеңнің жеке бекітілген нұсқасы көрсетілген. Баспа басылымы немесе барлық өлеңдер жинағы емес."
    : String(explicit!.label);
  const key = digest(
    `${provider}|${normalizedAuthorName(record.authors[0].name)}|${record.languageCode}|${edition}|${record.rights.licenseUrl ?? record.rights.license}`,
  );
  return {
    key,
    externalId: `poetry-collection-${key.slice(0, 32)}`,
    sourceEdition,
  };
}

async function section(
  provider: string,
  record: ImportRecord,
  client: PoetryClient,
): Promise<PoetrySection> {
  const raw = metadata(record);
  if (record.rights.status !== "AUTHORIZED" || !record.files.length)
    throw new ApiError(
      403,
      "POETRY_RIGHTS_REQUIRED",
      "Only complete poems with verified full-text rights can enter a readable collection.",
    );
  const fullPath = raw.sourceTextFile;
  const expected = raw.sourceTextSha256;
  if (
    typeof fullPath !== "string" ||
    !fullPath.startsWith("data/sources/files/") ||
    typeof expected !== "string" ||
    !/^[a-f0-9]{64}$/.test(expected)
  )
    throw new ApiError(
      400,
      "POETRY_TEXT_REQUIRED",
      "A pinned complete original UTF-8 text and checksum are required.",
    );
  const bytes = await readCachedContent(
    fullPath.slice("data/sources/files/".length),
  );
  if (digest(bytes) !== expected)
    throw new ApiError(
      400,
      "POETRY_CHECKSUM_MISMATCH",
      "The complete poem differs from its approved source text.",
    );
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (!text.trim() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text))
    throw new ApiError(
      400,
      "POETRY_TEXT_INVALID",
      "The source poem must be nonempty, valid UTF-8 literary text.",
    );
  const legacy = await client.bookSource.findUnique({
    where: {
      provider_externalId: {
        provider: provider as ImportManifest["provider"],
        externalId: record.externalId,
      },
    },
    select: { book: { select: { id: true, slug: true } } },
  });
  return {
    provider,
    externalId: record.externalId,
    title: record.title,
    position: 0,
    href: `poem-${digest(`${provider}:${record.externalId}`).slice(0, 16)}.xhtml`,
    sourceUrl: record.sourceUrl,
    ...(typeof raw.contributorHistoryUrl === "string"
      ? { contributorHistoryUrl: raw.contributorHistoryUrl }
      : {}),
    ...(typeof raw.sourceRevisionId === "number"
      ? { sourceRevisionId: raw.sourceRevisionId }
      : {}),
    sourceTextSha256: expected,
    originalText: text,
    record,
    ...(legacy
      ? { legacyBookId: legacy.book.id, legacySlug: legacy.book.slug }
      : {}),
  };
}

async function immutable(filename: string, bytes: Buffer) {
  await mkdir(path.dirname(filename), { recursive: true });
  try {
    await writeFile(filename, bytes, { flag: "wx" });
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST"))
      throw error;
    if (!(await readFile(filename)).equals(bytes))
      throw new Error("Immutable poetry artifact collision");
  }
}

export async function compilePoetryCollection(
  manifest: ImportManifest,
  records: ImportRecord[],
  previous: PoetryCollectionMetadata | undefined,
  client: PoetryClient = db,
) {
  if (!records.length)
    throw new Error("A poetry collection needs source poems");
  const identity = poetryIdentity(manifest.provider, records[0]);
  if (
    records.some(
      (record) =>
        poetryIdentity(manifest.provider, record).key !== identity.key,
    )
  )
    throw new ApiError(
      400,
      "POETRY_EDITION_MISMATCH",
      "Different authors, languages or source editions cannot be silently merged.",
    );
  const ordered = new Map(
    (previous?.poems ?? []).map((poem) => [
      `${poem.provider}:${poem.externalId}`,
      poem,
    ]),
  );
  for (const record of records) {
    const incoming = await section(manifest.provider, record, client);
    const itemKey = `${manifest.provider}:${record.externalId}`;
    const duplicate = [...ordered.entries()].find(
      ([key, poem]) =>
        key !== itemKey && poem.sourceTextSha256 === incoming.sourceTextSha256,
    );
    if (duplicate) {
      const [key, original] = duplicate;
      const alias: PoetryAlias = {
        provider: incoming.provider,
        externalId: incoming.externalId,
        title: incoming.title,
        sourceUrl: incoming.sourceUrl,
        sourceTextSha256: incoming.sourceTextSha256,
        record: incoming.record,
        ...(incoming.legacyBookId
          ? {
              legacyBookId: incoming.legacyBookId,
              legacySlug: incoming.legacySlug,
            }
          : {}),
      };
      const aliases = (original.aliases ?? []).filter(
        (entry) =>
          !(
            entry.provider === alias.provider &&
            entry.externalId === alias.externalId
          ),
      );
      ordered.set(key, { ...original, aliases: [...aliases, alias] });
    } else {
      const oldAliases = ordered.get(itemKey)?.aliases;
      ordered.set(itemKey, {
        ...incoming,
        ...(oldAliases?.length ? { aliases: oldAliases } : {}),
      });
    }
  }
  const poems = [...ordered.values()].map((poem, position) => ({
    ...poem,
    position,
  }));
  const authorName = records[0].authors[0].name;
  const collection: PoetryCollectionMetadata = {
    version: 1,
    generatorVersion: 2,
    key: identity.key,
    authorName,
    languageCode: records[0].languageCode,
    sourceEdition: identity.sourceEdition,
    selection: true,
    completeAgainstEdition: false,
    verifiedPoemCount: poems.length,
    readerValidationStatus: "SOURCE_VERIFIED",
    poems,
  };
  const title = "Өлеңдер жинағы";
  const xhtml = (name: string, content: string) =>
    `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" lang="${escapeXml(collection.languageCode)}" xml:lang="${escapeXml(collection.languageCode)}"><head><title>${escapeXml(name)}</title><link rel="stylesheet" href="book.css" type="text/css"/></head><body class="reading-poem">${content}</body></html>`;
  const zip = new JSZip();
  const date = new Date("2000-01-01T00:00:00Z");
  const add = (name: string, value: string, stored = false) =>
    zip.file(name, value, { date, compression: stored ? "STORE" : "DEFLATE" });
  add("mimetype", "application/epub+zip", true);
  add(
    "META-INF/container.xml",
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  );
  add(
    "EPUB/book.css",
    'body{font-family:Georgia,"Times New Roman",serif;line-height:1.65}h1{text-align:center;line-height:1.3}.author{text-align:center}.stanza{text-align:left;text-indent:0;margin:0 0 1em;break-inside:avoid}.source{font-size:.85em;text-indent:0}a{overflow-wrap:anywhere}',
  );
  const credits = (poem: PoetrySection) =>
    poem.contributorHistoryUrl
      ? `Wikisource contributors. <a href="${escapeXml(poem.contributorHistoryUrl)}">Үлес қосушылардың тарихы</a>. `
      : "";
  for (const poem of poems) {
    const stanzas = poem.originalText
      .split(/\r?\n[\t ]*\r?\n/)
      .map(
        (stanza) =>
          `<p class="stanza">${stanza.split(/\r?\n/).map(escapeXml).join("<br/>")}</p>`,
      )
      .join("");
    add(
      `EPUB/${poem.href}`,
      xhtml(
        poem.title,
        `<h1>${escapeXml(poem.title)}</h1><p class="author">${escapeXml(authorName)}</p><section id="work-source" class="poem">${stanzas}</section><p class="source"><a href="${escapeXml(poem.sourceUrl)}">Дереккөз${poem.sourceRevisionId ? ` · ${poem.sourceRevisionId}` : ""}</a> · ${credits(poem)}${escapeXml(poem.record.rights.license)}</p>`,
      ),
    );
  }
  const notice = `<h1>Дереккөз және құқықтар</h1><p>${escapeXml(authorName)} — ${title}. ${poems.length} толық дербес өлеңнен тұратын KITAPHANA таңдауы. Бұл белгілі бір баспа басылымының факсимилесі немесе автордың барлық өлеңдері емес.</p><p>${escapeXml(identity.sourceEdition)}</p><p>Өлеңдердің сөздері, жолдары, шумақтары мен тыныс белгілері өзгертілген жоқ. Реті — осы электрондық таңдаудың редакциялық реті; экрандық беттер баспа беттері ретінде көрсетілмейді.</p><ol>${poems.map((poem) => `<li>${escapeXml(poem.title)}. <a href="${escapeXml(poem.sourceUrl)}">Тексерілген түпнұсқа</a>. ${credits(poem)}${escapeXml(poem.record.rights.license)}. ${poem.record.rights.licenseUrl ? `<a href="${escapeXml(poem.record.rights.licenseUrl)}">Лицензия</a>.` : ""} SHA-256: ${poem.sourceTextSha256}.</li>`).join("")}</ol>`;
  add("EPUB/license.xhtml", xhtml("Дереккөз және құқықтар", notice));
  add(
    "EPUB/nav.xhtml",
    xhtml(
      "Мазмұны",
      `<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><h1>Мазмұны</h1><ol>${poems.map((poem) => `<li><a href="${poem.href}">${escapeXml(poem.title)}</a></li>`).join("")}<li><a href="license.xhtml">Дереккөз және құқықтар</a></li></ol></nav>`,
    ),
  );
  const modified = new Date(
    [...poems.map((poem) => poem.record.rights.checkedAt), manifest.generatedAt]
      .sort()
      .at(-1)!,
  )
    .toISOString()
    .replace(/\.\d+Z$/, "Z");
  add(
    "EPUB/package.opf",
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:kitaphana:poetry:${identity.key}</dc:identifier><dc:title>${title}</dc:title><dc:creator>${escapeXml(authorName)}</dc:creator><dc:language>${escapeXml(collection.languageCode)}</dc:language><dc:rights>${escapeXml(records[0].rights.license)}</dc:rights><meta property="dcterms:modified">${escapeXml(modified)}</meta></metadata><manifest>${poems.map((poem, i) => `<item id="p${i}" href="${poem.href}" media-type="application/xhtml+xml"/>`).join("")}<item id="license" href="license.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="style" href="book.css" media-type="text/css"/></manifest><spine>${poems.map((_, i) => `<itemref idref="p${i}"/>`).join("")}<itemref idref="license"/></spine></package>`,
  );
  const bytes = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
  });
  await validateEpub(bytes);
  const checksum = digest(bytes);
  const contentFile = `poetry-collections/${identity.key}/${checksum}.epub`;
  await immutable(path.resolve("data/sources/files", contentFile), bytes);
  const first = records[0];
  const record = recordSchema.parse({
    externalId: identity.externalId,
    canonicalKey: `edition:kitaphana:poetry:${identity.key}`,
    title: `${authorName} — ${title}`,
    authors: first.authors,
    sourceUrl: first.sourceUrl,
    languageCode: first.languageCode,
    publicationYear: null,
    description: `${authorName}. ${poems.length} тексерілген толық өлеңнен тұратын электрондық таңдау. Автордың барлық шығармалары немесе белгілі баспа басылымы ретінде ұсынылмайды.`,
    genres: first.genres,
    subjects: ["Поэзия", "Тексерілген авторлық таңдау"],
    rights: {
      ...first.rights,
      notes: `KITAPHANA curated selection, not a claimed published complete edition. ${poems.length} complete poems. Each original source/revision/rights/checksum is preserved in poetryCollection.poems and EPUB attribution. No literary text altered. ${first.rights.notes}`,
    },
    files: [
      {
        format: "EPUB",
        url: first.sourceUrl,
        sha256: checksum,
        mimeType: "application/epub+zip",
        contentFile,
      },
    ],
    rawMetadata: {
      workType: "poetry_collection",
      poetryCollection: collection,
      fullBookValidation: {
        status: "SOURCE_VERIFIED",
        workType: "poetry_collection",
        complete: true,
        completenessScope: "defined-curated-selection",
        textLanguage: first.languageCode,
        sourceEdition: identity.sourceEdition,
        files: [],
      },
    },
  });
  return { collection, record, checksum };
}

async function mapLegacy(
  collectionBookId: string,
  collectionSlug: string,
  collection: PoetryCollectionMetadata,
  client: PoetryClient,
) {
  for (const poem of collection.poems.flatMap((poem) => [
    poem,
    ...(poem.aliases ?? []).map((alias) => ({
      ...alias,
      href: poem.href,
      position: poem.position,
    })),
  ])) {
    const source = await client.bookSource.findUnique({
      where: {
        provider_externalId: {
          provider: poem.provider as ImportManifest["provider"],
          externalId: poem.externalId,
        },
      },
    });
    if (!source || source.bookId === collectionBookId) continue;
    const membership = JSON.stringify({
      collectionBookId,
      collectionSlug,
      sectionHref: poem.href,
      position: poem.position,
      sourceTextSha256: poem.sourceTextSha256,
    });
    await client.$executeRaw`UPDATE "BookSource" SET "rawMetadata" = COALESCE("rawMetadata", '{}'::jsonb) || jsonb_build_object('poetryMembership', ${membership}::jsonb) WHERE id = ${source.id}::uuid`;
  }
}

/** Serializes collection membership while normal import writes retain their own job fence. */
export async function groupPoemImport(
  manifest: ImportManifest,
  record: ImportRecord,
  mode: Mode,
  save: SaveCollection,
  transaction?: Prisma.TransactionClient,
  guard?: (transaction: Prisma.TransactionClient) => Promise<void>,
) {
  if (mode !== "APPROVED_CONTENT")
    throw new ApiError(
      400,
      "POETRY_COLLECTION_CONTENT_REQUIRED",
      "Individual poems are imported as verified collection sections, not standalone metadata cards. Use approved complete source texts.",
    );
  const identity = poetryIdentity(manifest.provider, record);
  const persist = async (lock: Prisma.TransactionClient) => {
    await lock.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`poetry:${identity.key}`}, 0))`;
    // Even an unchanged import writes legacy membership. Recheck the job after
    // waiting for the collection lock, before reads or the idempotent return.
    if (guard) await guard(lock);
    const existing = await lock.bookSource.findUnique({
      where: {
        provider_externalId: {
          provider: manifest.provider,
          externalId: identity.externalId,
        },
      },
      include: { book: { select: { id: true, slug: true } } },
    });
    const previous = (existing?.rawMetadata as Json | null)
      ?.poetryCollection as PoetryCollectionMetadata | undefined;
    const related = manifest.records.filter((candidate) => {
      if (!isIndividualPoem(candidate)) return false;
      try {
        return (
          poetryIdentity(manifest.provider, candidate).key === identity.key
        );
      } catch {
        return false;
      }
    });
    const records = related.length ? related : [record];
    if (
      previous &&
      previous.generatorVersion === 2 &&
      records.every((candidate) =>
        previous.poems.some((poem) =>
          [
            poem.record,
            ...(poem.aliases ?? []).map((alias) => alias.record),
          ].some(
            (original) =>
              original.externalId === candidate.externalId &&
              poetryRecordFingerprint(original) ===
                poetryRecordFingerprint(candidate),
          ),
        ),
      )
    ) {
      await mapLegacy(existing!.book.id, existing!.book.slug, previous, lock);
      return { bookId: existing!.book.id, duplicate: true };
    }
    const compiled = await compilePoetryCollection(
      manifest,
      records,
      previous,
      lock,
    );
    const result = await save(manifest, compiled.record, mode, lock);
    const book = await lock.book.update({
      where: { id: result.bookId },
      data: {
        visibility:
          compiled.collection.verifiedPoemCount > 1 ? "PUBLISHED" : "DRAFT",
      },
      select: { id: true, slug: true },
    });
    await mapLegacy(book.id, book.slug, compiled.collection, lock);
    return result;
  };
  return transaction
    ? persist(transaction)
    : db.$transaction(persist, { timeout: 60000 });
}
