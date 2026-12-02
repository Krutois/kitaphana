import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { createHash } from "node:crypto";
import { validateEpub } from "@/lib/epub-validation";

async function inertFixture(markup: string, stylesheet?: string) {
  const zip = new JSZip();
  zip.file("mimetype", "application/epub+zip", { compression: "STORE" });
  zip.file(
    "META-INF/container.xml",
    '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  );
  zip.file(
    "book.opf",
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><manifest><item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="chapter"/></spine></package>',
  );
  zip.file("chapter.xhtml", markup);
  if (stylesheet) zip.file("book.css", stylesheet);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

describe("original EPUB markup boundary (isolated synthetic security fixtures)", () => {
  it("preserves ordinary literary expression parentheses without allowing CSS expressions", async () => {
    const bytes = await inertFixture(
      "<html><body><p>Original fixture: powers of expression (which were certainly not great in ink).</p></body></html>",
    );
    const before = createHash("sha256").update(bytes).digest("hex");
    await expect(validateEpub(bytes)).resolves.toBeUndefined();
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(before);
  });
  it("rejects CSS expressions in external stylesheets including escaped spelling", async () => {
    await expect(
      validateEpub(
        await inertFixture(
          "<html><body>Fixture</body></html>",
          "body{width:expre\\73 sion(alert(1))}",
        ),
      ),
    ).rejects.toMatchObject({ code: "UNSAFE_EPUB" });
  });
  it("accepts an inert HTML doctype and HTTPS citation anchor without changing source bytes", async () => {
    const bytes = await inertFixture(
      '<!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml"><head><title>QA security fixture</title></head><body><p>Fixture only.</p><a href="https://www.gutenberg.org/policy/license.html">Original license</a></body></html>',
    );
    const before = createHash("sha256").update(bytes).digest("hex");
    await expect(validateEpub(bytes)).resolves.toBeUndefined();
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(before);
  });

  it.each([
    '<!DOCTYPE html [<!ENTITY e "unsafe">]><html><body>&e;</body></html>',
    '<!DOCTYPE html SYSTEM "https://attacker.example/dtd"><html><body>Fixture</body></html>',
    '<html><head><link rel="stylesheet" href="https://attacker.example/style.css"/></head><body>Fixture</body></html>',
    '<html><body><img src="https://attacker.example/tracker.png"/></body></html>',
    '<html><body><table background="https://attacker.example/tracker.png"><tr><td>Fixture</td></tr></table></body></html>',
    '<html><body><video poster="https://attacker.example/poster.png"></video></body></html>',
    '<html><body><a href="javascript:alert(1)">unsafe</a></body></html>',
    '<html><body><a href="https://example.test" onclick="alert(1)">unsafe</a></body></html>',
    '<html><body><p style="width:expression(alert(1))">Fixture</p></body></html>',
    "<html><head><style>body{width:expression/**/(alert(1))}</style></head><body>Fixture</body></html>",
    "<html><head><style>body{background:url(https://attacker.example/track)}</style></head><body>Fixture</body></html>",
  ])(
    "rejects active content, entities and externally loaded resources",
    async (markup) => {
      await expect(
        validateEpub(await inertFixture(markup)),
      ).rejects.toMatchObject({ code: "UNSAFE_EPUB" });
    },
  );
});
