import { expect, test } from "@playwright/test";

type Entry = {
  id: string;
  title: string;
  languageCode: string;
  authors: { name: string }[];
  genres: { slug: string }[];
  poetryCollection?: { verifiedPoemCount: number };
  files: { id: string }[];
};

test("verified prose filters exclude poetry without changing the complete reading shelf", async ({
  request,
}) => {
  const all = await request.get("/api/books?shelf=reading&pageSize=48");
  expect(all.ok()).toBeTruthy();
  const reading = await all.json();
  const poetry = await (
    await request.get("/api/books?shelf=poetry&pageSize=48")
  ).json();
  const prose = await (
    await request.get("/api/books?shelf=reading&workType=prose&pageSize=48")
  ).json();
  expect(reading.pagination.total).toBeGreaterThan(0);
  for (const invalid of [
    "constructor",
    "toString",
    "__proto__",
    "unsupported",
  ]) {
    const response = await request.get(
      `/api/books?shelf=reading&workType=${invalid}&pageSize=1`,
    );
    expect(response.status()).toBe(200);
    expect((await response.json()).pagination.total).toBe(
      reading.pagination.total,
    );
  }
  expect(prose.pagination.total + poetry.pagination.total).toBe(
    reading.pagination.total,
  );
  expect(
    prose.data.every(
      (entry: Entry) => !entry.poetryCollection && entry.files.length > 0,
    ),
  ).toBe(true);
  const proseIds = new Set(prose.data.map((entry: Entry) => entry.id));
  for (const entry of poetry.data as Entry[])
    expect(proseIds.has(entry.id)).toBe(false);
  for (const kind of ["novel", "novella", "nonfiction"]) {
    const response = await request.get(
      `/api/books?shelf=reading&workType=${kind}&pageSize=48`,
    );
    expect(response.ok()).toBeTruthy();
    const result = await response.json();
    expect(result.pagination.total).toBeGreaterThan(0);
    expect(
      result.data.every(
        (entry: Entry) => !entry.poetryCollection && entry.files.length > 0,
      ),
    ).toBe(true);
  }
});

test("Kazakh author and title search preserve language, genre and work-type constraints", async ({
  request,
}) => {
  const author = await (
    await request.get(
      `/api/books?shelf=reading&language=kk&workType=prose&q=${encodeURIComponent("Абай")}`,
    )
  ).json();
  expect(author.data.length).toBeGreaterThan(0);
  expect(
    author.data.every(
      (entry: Entry) =>
        entry.languageCode === "kk" &&
        !entry.poetryCollection &&
        entry.authors.some((person) => person.name.includes("Абай")),
    ),
  ).toBe(true);
  const book: Entry = author.data.find(
    (entry: Entry) => entry.title === "Қара сөздер",
  );
  expect(book).toBeTruthy();
  const genre = book.genres[0].slug;
  const title = await (
    await request.get(
      `/api/books?shelf=reading&workType=prose&language=kk&genre=${genre}&q=${encodeURIComponent(book.title)}`,
    )
  ).json();
  expect(title.data.map((entry: Entry) => entry.id)).toContain(book.id);
  expect(
    title.data.every((entry: Entry) =>
      entry.genres.some((item) => item.slug === genre),
    ),
  ).toBe(true);
  const noMatch = await (
    await request.get(
      `/api/books?shelf=reading&language=kk&workType=prose&q=qa-no-real-title-6284`,
    )
  ).json();
  expect(noMatch.pagination.total).toBe(0);
});

test("all prose sort modes paginate without missing or repeating books", async ({
  request,
}) => {
  let expectedIds: string[] | undefined;
  for (const sort of ["newest", "title", "popular", "rating"]) {
    const ids: string[] = [];
    let total = 0;
    for (let page = 1; ; page++) {
      const response = await request.get(
        `/api/books?shelf=reading&workType=prose&sort=${sort}&pageSize=48&page=${page}`,
      );
      expect(response.ok()).toBeTruthy();
      const result = await response.json();
      total = result.pagination.total;
      ids.push(...result.data.map((entry: Entry) => entry.id));
      if (page >= result.pagination.totalPages) break;
    }
    expect(new Set(ids).size).toBe(total);
    expect(ids.length).toBe(total);
    if (expectedIds) expect([...ids].sort()).toEqual(expectedIds);
    else expectedIds = [...ids].sort();
  }
});
