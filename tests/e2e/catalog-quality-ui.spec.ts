import { expect, test, type Page } from "@playwright/test";

type PoetryBook = {
  id: string;
  slug: string;
  title: string;
  authors: { name: string }[];
  poetryCollection?: { verifiedPoemCount: number };
};

async function poetryShelf(page: Page, query: string | URLSearchParams) {
  const response = await page.request.get(`/api/books?${query}`);
  expect(response.ok()).toBe(true);
  const { data } = (await response.json()) as { data: PoetryBook[] };
  expect(data.length).toBeGreaterThan(0);
  expect(
    data.every((book) => (book.poetryCollection?.verifiedPoemCount ?? 0) > 0),
  ).toBe(true);
  const abai = data.find((book) =>
    book.authors.some((author) => author.name === "Абай Құнанбайұлы"),
  );
  expect(abai).toBeTruthy();
  expect(abai!.title).toBe("Абай Құнанбайұлы — Өлеңдер жинағы");
  return { books: data, abai: abai! };
}

test("Kazakh homepage gives prose priority and keeps the poetry collection in its own section", async ({
  page,
}) => {
  const { books, abai } = await poetryShelf(
    page,
    "shelf=poetry&language=kk&availability=AVAILABLE&pageSize=6",
  );
  await page.goto("/kk");
  const prose = page.locator(".kazakh-literature-section:visible");
  const poetry = page.locator(".kazakh-poetry-section:visible");
  await expect(
    prose.getByRole("heading", { name: "Қазақ әдебиеті: толық мәтіндер" }),
  ).toBeVisible();
  await expect(
    prose.getByText("Қара сөздер", { exact: true }).first(),
  ).toBeVisible();
  await expect(prose.getByText(/Өлеңдер жинағы/u)).toHaveCount(0);
  await expect(
    page.locator(".hero-art:visible").getByText(/Өлеңдер жинағы/u),
  ).toHaveCount(0);
  await expect(
    page.locator(".book-strip:visible").getByText(/Өлеңдер жинағы/u),
  ).toHaveCount(0);
  await expect(
    poetry.getByRole("heading", {
      name: "Өлеңдер жинағы",
      exact: true,
      level: 2,
    }),
  ).toBeVisible();
  await expect(poetry.locator(".book-card")).toHaveCount(books.length);
  await expect(
    poetry.getByRole("link", { name: abai.title, exact: true }),
  ).toBeVisible();
  for (const book of books)
    await expect(
      poetry.locator(`.book-card h3 a[href="/kk/books/${book.slug}"]`),
    ).toHaveText(book.title);
  const genreLabels = (
    await page
      .locator(".category-list:visible")
      .last()
      .locator("a")
      .allTextContents()
  ).map((label) => label.trim());
  expect(new Set(genreLabels).size).toBe(genreLabels.length);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
});

test("work-type filtering survives search and sort and clears when opening Poetry", async ({
  page,
}, info) => {
  await page.goto("/en/catalog?shelf=reading&workType=prose&language=kk");
  if (info.project.name === "mobile")
    await page.getByRole("button", { name: "Filters", exact: true }).click();
  const workType = page.getByRole("combobox", {
    name: "Work type",
    exact: true,
  });
  await expect(workType).toHaveValue("prose");
  await workType.selectOption("nonfiction");
  if (info.project.name === "mobile")
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Close", exact: true })
      .click();
  await page
    .getByRole("searchbox", { name: "Search", exact: true })
    .fill("Абай");
  await page.locator("#sort").selectOption("title");
  await expect
    .poll(() => {
      const query = new URL(page.url()).searchParams;
      return [
        query.get("q"),
        query.get("workType"),
        query.get("language"),
        query.get("sort"),
      ];
    })
    .toEqual(["Абай", "nonfiction", "kk", "title"]);
  await expect(page.locator(".book-card:visible")).toHaveCount(1);
  await expect(
    page
      .locator(".book-card:visible")
      .getByRole("link", { name: "Қара сөздер", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Poetry", exact: true }).click();
  await expect
    .poll(() => new URL(page.url()).searchParams.has("workType"))
    .toBe(false);
  const { books, abai } = await poetryShelf(
    page,
    new URL(page.url()).searchParams,
  );
  await expect(page.locator(".book-card:visible")).toHaveCount(books.length);
  await expect(
    page
      .locator(".book-card:visible")
      .getByRole("link", { name: abai.title, exact: true }),
  ).toBeVisible();
});
