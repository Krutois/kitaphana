import JSZip from "jszip";
import { inflateRawSync } from "node:zlib";
import { ApiError } from "./security";
const invalid = () =>
  new ApiError(
    400,
    "UNSAFE_EPUB",
    "EPUB must be an unencrypted, bounded archive without active or remote content.",
  );
/** Inspect ZIP directory before inflating anything; EPUB.js receives only bounded inert content. */
export async function validateEpub(bytes: Buffer) {
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw invalid();
  const count = bytes.readUInt16LE(end + 10),
    directorySize = bytes.readUInt32LE(end + 12),
    offset = bytes.readUInt32LE(end + 16);
  if (
    count === 0 ||
    count > 1000 ||
    count !== bytes.readUInt16LE(end + 8) ||
    directorySize > 2 * 1024 * 1024 ||
    offset + directorySize !== end ||
    bytes.readUInt16LE(end + 4) !== 0 ||
    bytes.readUInt16LE(end + 6) !== 0
  )
    throw invalid();
  let cursor = offset,
    total = 0;
  for (let n = 0; n < count; n++) {
    if (cursor + 46 > bytes.length || bytes.readUInt32LE(cursor) !== 0x02014b50)
      throw invalid();
    const flags = bytes.readUInt16LE(cursor + 8),
      method = bytes.readUInt16LE(cursor + 10),
      compressed = bytes.readUInt32LE(cursor + 20),
      uncompressed = bytes.readUInt32LE(cursor + 24),
      nameLength = bytes.readUInt16LE(cursor + 28),
      extraLength = bytes.readUInt16LE(cursor + 30),
      commentLength = bytes.readUInt16LE(cursor + 32);
    const name = bytes
      .subarray(cursor + 46, cursor + 46 + nameLength)
      .toString("utf8");
    total += uncompressed;
    if (
      flags & 1 ||
      ![0, 8].includes(method) ||
      uncompressed > 10 * 1024 * 1024 ||
      total > 60 * 1024 * 1024 ||
      (uncompressed > 1024 * 1024 &&
        uncompressed / Math.max(1, compressed) > 100) ||
      name.includes("..") ||
      name.startsWith("/") ||
      name.includes("\\") ||
      /META-INF\/(encryption|rights)\.xml/i.test(name) ||
      (!name.endsWith("/") &&
        name !== "mimetype" &&
        !/\.(xhtml|html?|xml|opf|ncx|svg|css|png|jpe?g|gif|webp|avif|woff2?|ttf|otf)$/i.test(
          name,
        ))
    )
      throw invalid();
    const local = bytes.readUInt32LE(cursor + 42);
    if (local + 30 > offset || bytes.readUInt32LE(local) !== 0x04034b50)
      throw invalid();
    const dataStart =
      local +
      30 +
      bytes.readUInt16LE(local + 26) +
      bytes.readUInt16LE(local + 28);
    if (dataStart + compressed > offset) throw invalid();
    try {
      const output =
        method === 0
          ? bytes.subarray(dataStart, dataStart + compressed)
          : inflateRawSync(bytes.subarray(dataStart, dataStart + compressed), {
              maxOutputLength: 10 * 1024 * 1024,
            });
      if (output.length !== uncompressed) throw invalid();
    } catch {
      throw invalid();
    }
    cursor += 46 + nameLength + extraLength + commentLength;
    if (cursor > offset + directorySize) throw invalid();
  }
  if (cursor !== offset + directorySize) throw invalid();
  const archive = await JSZip.loadAsync(bytes, { checkCRC32: false });
  if (Object.keys(archive.files).length !== count) throw invalid();
  const mime = archive.file("mimetype"),
    container = archive.file("META-INF/container.xml");
  if (
    !mime ||
    !container ||
    (await mime.async("string")).trim() !== "application/epub+zip"
  )
    throw invalid();
  for (const entry of Object.values(archive.files)) {
    if (entry.dir) continue;
    const raw = await entry.async("string");
    if (
      /\.(xhtml|html?|xml|opf|ncx|svg|css)$/i.test(entry.name) ||
      /^\s*</.test(raw)
    ) {
      const text = raw
        .replace(/&#x([0-9a-f]+);?/gi, (_, n: string) =>
          String.fromCharCode(parseInt(n, 16)),
        )
        .replace(/&#(\d+);?/g, (_, n: string) => String.fromCharCode(Number(n)))
        .replace(/&colon;/gi, ":")
        .replace(/&(?:tab|newline);/gi, "")
        .replace(/[\u0000-\u001f]/g, "");
      // An HTML5 doctype is inert; entity declarations or external DTDs are not.
      const inert = text.replace(/<!DOCTYPE\s+html\s*>/gi, "");
      if (
        /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet|<\s*(script|iframe|object|embed|form|base|foreignObject)\b|\bon\w+\s*=|(?:javascript|vbscript)\s*:|@import|url\(\s*["']?\s*(?:https?:|\/\/|data:)/i.test(
          inert,
        )
      )
        throw invalid();
      // Source-attribution/footnote hyperlinks are retained unchanged. They are
      // user-initiated navigation only, never permission for remote images,
      // stylesheets, OPF resources, SVG uses or executable/data schemes.
      const tags = inert.match(/<\s*[a-z][^>]*>/gi) ?? [];
      // Literary prose can contain "expression (...)". Only CSS contexts can
      // execute a CSS expression; do not rewrite or reject the original prose.
      const css = /\.css$/i.test(entry.name)
        ? [inert]
        : [
            ...Array.from(
              inert.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi),
              (match) => match[1],
            ),
            ...tags.flatMap((tag) =>
              Array.from(
                tag.matchAll(
                  /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
                ),
                (match) => match[1] ?? match[2] ?? match[3],
              ),
            ),
          ];
      if (
        css.some((value) =>
          /expression\s*\(/i.test(
            value
              .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, hex: string) =>
                String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)),
              )
              .replace(/\\([^\r\n])/g, "$1")
              .replace(/\/\*[\s\S]*?\*\//g, ""),
          ),
        )
      )
        throw invalid();
      for (const tag of tags) {
        const tagName = /^<\s*([a-z][\w:-]*)/i.exec(tag)?.[1].toLowerCase();
        if (
          tagName === "meta" &&
          /http-equiv\s*=\s*["']?\s*refresh\b/i.test(tag)
        )
          throw invalid();
        const attributes = tag.matchAll(
          /\b((?:[\w-]+:)?(?:href|src)|srcset|action|formaction|poster|background)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
        );
        for (const attribute of attributes) {
          const name = attribute[1].toLowerCase();
          const value = (
            attribute[2] ??
            attribute[3] ??
            attribute[4] ??
            ""
          ).trim();
          if (
            name === "srcset" &&
            /(?:[a-z][a-z0-9+.-]*:|\/\/|(?:^|,)\s*\/)/i.test(value)
          )
            throw invalid();
          const external = /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(value);
          if (!external) continue;
          if (tagName === "a" && name === "href" && /^https:\/\//i.test(value))
            continue;
          throw invalid();
        }
      }
      // Backslashes in literary text (e.g. a quoted filesystem path) are inert.
      // Escaped resource names and CSS remain forbidden; never edit source prose.
      if (
        tags.some((tag) => tag.includes("\\")) ||
        css.some((value) => value.includes("\\"))
      )
        throw invalid();
    }
  }
}
