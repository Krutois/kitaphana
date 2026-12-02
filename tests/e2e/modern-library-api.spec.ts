import { expect, test } from "@playwright/test";
import { qaDatabase } from "./fixtures";

test.afterAll(async () => qaDatabase.$disconnect());

test("contemporary reading results require verified work evidence and complete files", async ({
  request,
}) => {
  const response = await request.get(
    "/api/books?shelf=reading&period=contemporary&pageSize=48",
  );
  expect(response.ok()).toBe(true);
  const { data, pagination } = await response.json();
  expect(pagination.total).toBeGreaterThan(0);
  expect(
    data.every(
      (book: { files: unknown[]; readingAvailability: string }) =>
        book.readingAvailability === "AVAILABLE" && book.files.length > 0,
    ),
  ).toBe(true);
  const sources = await qaDatabase.bookSource.findMany({
    where: { bookId: { in: data.map((book: { id: string }) => book.id) } },
    select: { bookId: true, rawMetadata: true },
  });
  for (const book of data) {
    const eligible = sources
      .filter((source) => source.bookId === book.id)
      .some((source) => {
        const metadata = source.rawMetadata as {
          contemporary?: {
            verified?: boolean;
            originalPublicationYear?: number;
            workVerified?: boolean;
            workEvidenceUrl?: string;
          };
        } | null;
        const year = metadata?.contemporary?.originalPublicationYear;
        return (
          metadata?.contemporary?.verified === true &&
          ((Number.isInteger(year) &&
            year! >= 1991 &&
            year! <= new Date().getUTCFullYear()) ||
            (metadata.contemporary.workVerified === true &&
              typeof metadata.contemporary.workEvidenceUrl === "string" &&
              metadata.contemporary.workEvidenceUrl.startsWith("https://")))
        );
      });
    expect(eligible, book.title).toBe(true);
  }
});

test("protected official-access Kazakh records remain outside the verified reading shelf", async ({
  request,
}) => {
  const response = await request.get(
    "/api/books?shelf=bibliography&genre=contemporary-literature&language=kk&pageSize=48",
  );
  expect(response.ok()).toBe(true);
  const { data } = await response.json();
  const external = data.filter(
    (book: { readingAvailability: string; officialAccessLinks?: unknown[] }) =>
      book.readingAvailability === "METADATA_ONLY" &&
      book.officialAccessLinks?.length,
  );
  expect(external.length).toBeGreaterThan(0);
  const reading = await (
    await request.get(
      "/api/books?shelf=reading&period=contemporary&language=kk&pageSize=48",
    )
  ).json();
  const ids = new Set(reading.data.map((book: { id: string }) => book.id));
  for (const book of external) {
    expect(book.files).toHaveLength(0);
    expect(ids.has(book.id)).toBe(false);
    for (const link of book.officialAccessLinks) {
      const url = new URL(link.url);
      expect(url.protocol).toBe("https:");
      expect(url.username).toBe("");
      expect(url.password).toBe("");
      expect(["READ", "BUY"]).toContain(link.kind);
      expect(link.label.trim().length).toBeGreaterThan(0);
    }
  }
});
