import { describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { createHash } from "node:crypto";

vi.mock("../../src/lib/db", () => ({ db: {} }));
import { validateEpub } from "../../src/lib/epub-validation";

async function epubWithChapter(content: string) {
  const zip = new JSZip();
  zip.file("mimetype", "application/epub+zip", {
    compression: "STORE",
    createFolders: false,
  });
  zip.file(
    "META-INF/container.xml",
    '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
    { createFolders: false },
  );
  zip.file(
    "OEBPS/content.opf",
    '<package><manifest><item id="chapter" href="chapter.xhtml"/></manifest></package>',
    { createFolders: false },
  );
  zip.file("OEBPS/chapter.xhtml", content, { createFolders: false });
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

function centralEntry(bytes: Buffer, expectedName: string) {
  const end = bytes.length - 22;
  let cursor = bytes.readUInt32LE(end + 16);
  for (let count = bytes.readUInt16LE(end + 10); count > 0; count--) {
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const name = bytes
      .subarray(cursor + 46, cursor + 46 + nameLength)
      .toString("utf8");
    if (name === expectedName) return cursor;
    cursor +=
      46 +
      nameLength +
      bytes.readUInt16LE(cursor + 30) +
      bytes.readUInt16LE(cursor + 32);
  }
  throw new Error(`Missing QA ZIP entry ${expectedName}`);
}

describe("EPUB archive safety before reader rendering", () => {
  it("preserves literal backslashes in literary text without rewriting the EPUB", async () => {
    const bytes = await epubWithChapter(
      String.raw`<html><body><p>The character wrote C:\notes\draft and then \o/ on the page.</p></body></html>`,
    );
    const before = createHash("sha256").update(bytes).digest("hex");
    await expect(validateEpub(bytes)).resolves.toBeUndefined();
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(before);
  });

  it.each([
    String.raw`<html><body><a href="chapter\next.xhtml">Unsafe path</a></body></html>`,
    String.raw`<html><body><p title="escaped\attribute">Text</p></body></html>`,
    String.raw`<html><head><style>p{color:\72 ed}</style></head><body><p>Text</p></body></html>`,
    String.raw`<html><body><p style="color:\72 ed">Text</p></body></html>`,
  ])(
    "still rejects backslashes in attributes and embedded CSS",
    async (markup) => {
      await expect(
        validateEpub(await epubWithChapter(markup)),
      ).rejects.toMatchObject({ status: 400, code: "UNSAFE_EPUB" });
    },
  );

  it("accepts an inert EPUB container and relative chapter content", async () => {
    await expect(
      validateEpub(
        await epubWithChapter(
          '<html><body><h1>Original CC0 sample</h1><a href="chapter.xhtml#next">Next</a></body></html>',
        ),
      ),
    ).resolves.toBeUndefined();
  });

  it.each([
    "<html><body><script>alert(1)</script></body></html>",
    '<html><body onload="alert(1)">Content</body></html>',
    '<html><body><a href="java&#x73;cript:alert(1)">Click</a></body></html>',
    '<html><body><img src="https://tracker.example/image.png"/></body></html>',
    '<html><body><iframe src="chapter.xhtml"/></body></html>',
    '<html><head><style>@import "https://tracker.example/style.css";</style></head><body/></html>',
    '<!DOCTYPE html [<!ENTITY test SYSTEM "file:///etc/passwd">]><html><body>&test;</body></html>',
    '<html><body><img src="data:image/svg+xml,test"/></body></html>',
  ])("rejects active or remote document content", async (content) => {
    await expect(
      validateEpub(await epubWithChapter(content)),
    ).rejects.toMatchObject({ status: 400, code: "UNSAFE_EPUB" });
  });

  it("rejects EOCD entry-count tampering that leaves extra central-directory entries", async () => {
    const bytes = await epubWithChapter(
      "<html><body>Safe content</body></html>",
    );
    const end = bytes.length - 22;
    bytes.writeUInt16LE(1, end + 8);
    bytes.writeUInt16LE(1, end + 10);
    await expect(validateEpub(bytes)).rejects.toMatchObject({
      code: "UNSAFE_EPUB",
    });
  });

  it("rejects central-directory size claims that differ from actual inflated output", async () => {
    const bytes = await epubWithChapter(
      `<html><body>${"Original content. ".repeat(200)}</body></html>`,
    );
    const entry = centralEntry(bytes, "OEBPS/chapter.xhtml");
    bytes.writeUInt32LE(1, entry + 24);
    await expect(validateEpub(bytes)).rejects.toMatchObject({
      code: "UNSAFE_EPUB",
    });
  });

  it("caps inflation even when the directory lies about an oversized compressed member", async () => {
    const bytes = await epubWithChapter("x".repeat(11 * 1024 * 1024));
    const entry = centralEntry(bytes, "OEBPS/chapter.xhtml");
    bytes.writeUInt32LE(1024, entry + 24);
    await expect(validateEpub(bytes)).rejects.toMatchObject({
      code: "UNSAFE_EPUB",
    });
  });

  it("rejects encrypted entries", async () => {
    const bytes = await epubWithChapter(
      "<html><body>Safe content</body></html>",
    );
    const entry = centralEntry(bytes, "OEBPS/chapter.xhtml");
    bytes.writeUInt16LE(bytes.readUInt16LE(entry + 8) | 1, entry + 8);
    await expect(validateEpub(bytes)).rejects.toMatchObject({
      code: "UNSAFE_EPUB",
    });
  });
});
