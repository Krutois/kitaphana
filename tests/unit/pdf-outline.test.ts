import { describe, expect, it, vi } from "vitest";
import {
  loadPdfOutline,
  resolvePdfDestination,
  type PdfOutlineDocument,
  type PdfOutlineItem,
} from "../../src/components/reader/pdf-outline";
function document(outline: PdfOutlineItem[] | null = null): PdfOutlineDocument {
  return {
    numPages: 12,
    getOutline: async () => outline,
    getDestination: vi.fn(async (name: string) =>
      name === "chapter"
        ? [{ num: 5, gen: 0 }, { name: "XYZ" }, null, null, null]
        : null,
    ),
    getPageIndex: vi.fn(async (ref) => (ref.num === 5 ? 4 : 11)),
  };
}

describe("real PDF outline destinations", () => {
  it("resolves named destinations and indirect references to physical one-based pages", async () => {
    const pdf = document();
    expect(await resolvePdfDestination(pdf, "chapter")).toBe(5);
    expect(pdf.getDestination).toHaveBeenCalledWith("chapter");
    expect(pdf.getPageIndex).toHaveBeenCalledWith({ num: 5, gen: 0 });
    expect(await resolvePdfDestination(pdf, [{ num: 7, gen: 0 }])).toBe(12);
  });
  it("accepts zero-based explicit page numbers without confusing them with printed page labels", async () => {
    expect(await resolvePdfDestination(document(), [0, { name: "Fit" }])).toBe(
      1,
    );
    expect(await resolvePdfDestination(document(), [11])).toBe(12);
  });
  it("does not fabricate targets for absent, malformed or out-of-range destinations", async () => {
    const pdf = document();
    for (const dest of [
      null,
      [],
      "missing",
      [-1],
      [12],
      [1.5],
      [{ num: -2, gen: 0 }],
      ["4"],
      [{}],
    ])
      expect(await resolvePdfDestination(pdf, dest)).toBeNull();
  });
  it("retains original titles and nesting while omitting URL actions and broken targets", async () => {
    const pdf = document([
      {
        title: "  Әліппе — бірінші бөлім ",
        dest: [0],
        items: [{ title: "Қазақша тарау", dest: "chapter" }],
      },
      {
        title: "External",
        dest: [3],
        url: "https://example.test/",
        items: [{ title: "Өзге тарау", dest: [7] }],
      },
      { title: "Broken", dest: "missing" },
      { title: "Last", dest: [11] },
    ]);
    expect(await loadPdfOutline(pdf)).toEqual([
      {
        id: "pdf-outline-0",
        label: "Әліппе — бірінші бөлім",
        href: "#page=1",
        depth: 0,
        pdfPage: 1,
      },
      {
        id: "pdf-outline-0-0",
        label: "Қазақша тарау",
        href: "#page=5",
        depth: 1,
        pdfPage: 5,
      },
      {
        id: "pdf-outline-1-0",
        label: "Өзге тарау",
        href: "#page=8",
        depth: 1,
        pdfPage: 8,
      },
      {
        id: "pdf-outline-3",
        label: "Last",
        href: "#page=12",
        depth: 0,
        pdfPage: 12,
      },
    ]);
  });
  it("keeps valid siblings if a single PDF reference fails to resolve", async () => {
    const pdf = document([
      { title: "Broken", dest: [{ num: 2, gen: 0 }] },
      { title: "Real ending", dest: [11] },
    ]);
    pdf.getPageIndex = async () => {
      throw new Error("Missing reference");
    };
    expect(
      (await loadPdfOutline(pdf)).map((chapter) => chapter.pdfPage),
    ).toEqual([12]);
  });
  it("returns no invented chapters for a PDF without an outline", async () => {
    expect(await loadPdfOutline(document())).toEqual([]);
  });
});
