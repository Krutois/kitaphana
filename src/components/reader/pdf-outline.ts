/** Resolve only real, internal PDF outline destinations to physical pages. */
export type PdfOutlineItem = {
  title: string;
  dest: string | unknown[] | null;
  url?: string | null;
  items?: PdfOutlineItem[];
};
export type PdfOutlineDocument = {
  numPages: number;
  getOutline(): Promise<PdfOutlineItem[] | null>;
  getDestination(name: string): Promise<unknown[] | null>;
  getPageIndex(ref: { num: number; gen: number }): Promise<number>;
};
export type PdfChapter = {
  id: string;
  label: string;
  href: string;
  depth: number;
  pdfPage: number;
};

export async function resolvePdfDestination(
  pdf: PdfOutlineDocument,
  destination: PdfOutlineItem["dest"],
): Promise<number | null> {
  const explicit =
    typeof destination === "string"
      ? await pdf.getDestination(destination)
      : destination;
  if (!Array.isArray(explicit) || !explicit.length) return null;
  const target = explicit[0];
  let index: number;
  if (typeof target === "number" && Number.isInteger(target)) index = target;
  else if (
    target &&
    typeof target === "object" &&
    "num" in target &&
    "gen" in target &&
    Number.isInteger(target.num) &&
    Number.isInteger(target.gen) &&
    Number(target.num) > 0 &&
    Number(target.gen) >= 0
  ) {
    index = await pdf.getPageIndex({
      num: Number(target.num),
      gen: Number(target.gen),
    });
  } else return null;
  return Number.isInteger(index) && index >= 0 && index < pdf.numPages
    ? index + 1
    : null;
}

export async function loadPdfOutline(
  pdf: PdfOutlineDocument,
): Promise<PdfChapter[]> {
  const outline = await pdf.getOutline();
  if (!outline) return [];
  const chapters: PdfChapter[] = [];
  const seen = new WeakSet<object>();
  async function walk(items: PdfOutlineItem[], depth: number, parent: string) {
    for (const [index, item] of items.entries()) {
      if (!item || typeof item !== "object" || seen.has(item)) continue;
      seen.add(item);
      const id = `${parent}-${index}`;
      let page: number | null = null;
      // URL actions are not chapters and must never be followed as destinations.
      if (!item.url) {
        try {
          page = await resolvePdfDestination(pdf, item.dest);
        } catch {
          /* An invalid destination must not hide valid sibling entries. */
        }
      }
      if (
        page !== null &&
        typeof item.title === "string" &&
        item.title.trim()
      ) {
        chapters.push({
          id,
          label: item.title.trim(),
          href: `#page=${page}`,
          depth,
          pdfPage: page,
        });
      }
      if (Array.isArray(item.items) && depth < 128)
        await walk(item.items, depth + 1, id);
    }
  }
  await walk(outline, 0, "pdf-outline");
  return chapters;
}
