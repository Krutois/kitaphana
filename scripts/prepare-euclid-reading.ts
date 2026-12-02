import "dotenv/config";
import { PDFDocument } from "pdf-lib";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { manifestSchema } from "../src/lib/imports/manifest";
const digest = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
async function main() {
  const previous =
    "data/sources/snapshots/full-books/existing-audit-af3e8f719673d1c36be51c3f91d9a4608f0a3862fe0dc6898852292b26e7003e.json";
  const audit = manifestSchema.parse(
    JSON.parse(await readFile(previous, "utf8")),
  );
  const record = audit.records.find((item) => item.externalId === "21076");
  if (!record) throw new Error("Reviewed source missing");
  const originalSha = record.files[0].sha256;
  const sourceBytes = await readFile(
    "data/sources/files/" + record.files[0].contentFile,
  );
  if (digest(sourceBytes) !== record.files[0].sha256)
    throw new Error("Pinned PDF changed");
  const original = await PDFDocument.load(sourceBytes);
  if (original.getPageCount() !== 228)
    throw new Error("Source edition page count differs");
  const result = await PDFDocument.create();
  const sourcePageNumbers = [
    ...Array.from({ length: 212 }, (_, i) => i + 1),
    ...Array.from({ length: 9 }, (_, i) => i + 220),
  ];
  const pages = await result.copyPages(
    original,
    sourcePageNumbers.map((page) => page - 1),
  );
  for (const page of pages) result.addPage(page);
  result.setTitle(
    "The First Six Books of the Elements of Euclid — complete Casey 1885 teaching text, without publisher advertisements",
  );
  result.setAuthor("Euclid; John Casey (1820–1891)");
  result.setSubject(
    "Reading edition: original book pages 1–212 plus Project Gutenberg correction notes and license on source pages 220–228. Publisher advertisements 213–219 omitted; not a facsimile of the complete bound volume.",
  );
  const bytes = Buffer.from(await result.save());
  const sha = digest(bytes);
  const contentFile = `euclid-reading/casey1885-${sha}.pdf`;
  await mkdir("data/sources/files/euclid-reading", { recursive: true });
  await writeFile("data/sources/files/" + contentFile, bytes, { flag: "wx" });
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const originalTask = pdfjs.getDocument({
    data: new Uint8Array(sourceBytes),
  });
  const originalPdf = await originalTask.promise;
  const readingTask = pdfjs.getDocument({
    data: new Uint8Array(bytes),
  });
  const readingPdf = await readingTask.promise;
  const textHashes: {
    sourcePage: number;
    readingPage: number;
    sha256: string;
  }[] = [];
  for (let index = 0; index < sourcePageNumbers.length; index++) {
    const a = await originalPdf.getPage(sourcePageNumbers[index]);
    const b = await readingPdf.getPage(index + 1);
    const text = async (page: typeof a) =>
      (await page.getTextContent()).items
        .map((item) => ("str" in item ? item.str : ""))
        .join("\n");
    const first = await text(a),
      second = await text(b);
    if (first !== second)
      throw new Error(`Copied page text differs: ${index + 1}`);
    textHashes.push({
      sourcePage: sourcePageNumbers[index],
      readingPage: index + 1,
      sha256: digest(Buffer.from(first)),
    });
    a.cleanup();
    b.cleanup();
  }
  await originalTask.destroy();
  await readingTask.destroy();
  const now = new Date().toISOString();
  const raw = record.rawMetadata as Record<string, unknown>;
  const oldValidation = raw.fullBookValidation as Record<string, unknown>;
  record.rawMetadata = {
    ...raw,
    fullBookValidation: {
      ...oldValidation,
      status: "SOURCE_VERIFIED",
      pageCount: 221,
      pdfPageCount: 221,
      sourceEdition:
        "John Casey, third edition 1885: complete teaching text, with Gutenberg corrections/license; reading adaptation excludes publisher advertisements, not a full bound-volume facsimile",
      fileSha256: sha,
      sourcePackageUnmodified: false,
      pdfAuditPending: false,
      sourcePageNumbers,
      sourceOriginalSha256: record.files[0].sha256,
      originalLiteraryPageCount: 212,
      pageTextHashes: textHashes,
      adaptation:
        "Only publisher advertisements from source physical pages 213–219 omitted. Complete main teaching work pages1–212, including THE END, retained verbatim; PG correction notes/full license220–228 retained. New PDF physical pages1–221; original teaching pages1–212 retain page positions.",
    },
  };
  record.rights = {
    ...record.rights,
    status: "AUTHORIZED",
    checkedAt: now,
    notes:
      record.rights.notes +
      " Reading adaptation: complete main Casey1885 teaching text1–212 and PG correction/license220–228 only; publisher-advertisement prose213–219 by other contributors omitted, including Joseph B. Casey preface/review excerpts. Original PDF preserved privately pending separate paratext rights review. All retained221pages text compared exactly to source; page mapping in provenance.",
  };
  record.files = [{ ...record.files[0], sha256: sha, contentFile }];
  const manifest = { ...audit, generatedAt: now, records: [record] };
  const encoded = JSON.stringify(manifest, null, 2) + "\n";
  const filename = `data/sources/snapshots/full-books/euclid-reading-${digest(Buffer.from(encoded))}.json`;
  await writeFile(filename, encoded, { flag: "wx" });
  await writeFile(
    "docs/EUCLID_READING_ADAPTATION.json",
    JSON.stringify(
      {
        checkedAt: now,
        manifest: filename,
        originalSha256: originalSha,
        readingSha256: sha,
        sourcePages: 228,
        readingPages: 221,
        literaryPagesPreserved: 212,
        retainedPageTextComparisons: textHashes.length,
        omittedOnly: "Publisher advertisements sourcepages213–219",
        rightsOriginalUnresolved:
          "Unestablished terms for JosephBCasey and advertising review authors; original file retained as private history, not asserted newly authorized.",
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    JSON.stringify({
      manifest: filename,
      readingPages: 221,
      pageTextComparisons: textHashes.length,
      passed: true,
    }),
  );
}
main().catch((error) => {
  console.error(
    error instanceof Error ? error.message : "PDF adaptation failed",
  );
  process.exitCode = 1;
});
