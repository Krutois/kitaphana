import { expect, test } from "@playwright/test";

test("Kazakh homepage separates contemporary access, novels, recommendations and newly added books", async ({
  page,
}) => {
  await page.goto("/kk");
  for (const name of [
    "Заманауи қазақ әдебиеті",
    "Қазақ романдары",
    "Оқуға болатын кітаптар",
    "Ұсынылатын кітаптар",
    "Жаңа кітаптар",
  ])
    await expect(
      page.getByRole("heading", { name, exact: true, level: 2 }),
    ).toBeVisible();
  await expect(page.getByRole("heading", { name: /Танымал/ })).toHaveCount(0);
  const contemporary = page.locator(".contemporary-kazakh-section");
  const response = await page.request.get(
    "/api/books?shelf=reading&period=contemporary&language=kk&pageSize=6",
  );
  expect(response.ok()).toBe(true);
  const result = await response.json();
  if (!result.data.length) {
    await expect(contemporary.locator(".book-card")).toHaveCount(0);
    await expect(
      contemporary.getByRole("link", {
        name: "Ресми оқу және сатып алу сілтемелері",
        exact: true,
      }),
    ).toHaveAttribute(
      "href",
      "/kk/catalog?shelf=bibliography&genre=contemporary-literature&language=kk",
    );
  } else {
    await expect(contemporary.locator(".book-card")).toHaveCount(
      result.data.length,
    );
    expect(
      result.data.every(
        (book: { languageCode: string; files: unknown[] }) =>
          book.languageCode === "kk" && book.files.length > 0,
      ),
    ).toBe(true);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
});

test("contemporary filter survives search, sort and opening the bibliographic shelf", async ({
  page,
}, info) => {
  await page.goto("/en/catalog?shelf=reading&period=contemporary&language=en");
  if (info.project.name === "mobile")
    await page.getByRole("button", { name: "Filters", exact: true }).click();
  const period = page.getByRole("combobox", {
    name: "Literary period",
    exact: true,
  });
  await expect(period).toHaveValue("contemporary");
  await expect(
    page
      .locator(".catalog-sidebar:visible")
      .getByText(
        "Contemporary works verified against sources. A reprint date is not treated as the work’s original publication date.",
        { exact: true },
      ),
  ).toBeVisible();
  if (info.project.name === "mobile")
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Close", exact: true })
      .click();
  await page
    .getByRole("searchbox", { name: "Search", exact: true })
    .fill("Cory");
  await page.locator("#sort").selectOption("title");
  await expect
    .poll(() => {
      const params = new URL(page.url()).searchParams;
      return [
        params.get("period"),
        params.get("q"),
        params.get("sort"),
        params.get("language"),
      ];
    })
    .toEqual(["contemporary", "Cory", "title", "en"]);
  await page
    .getByRole("button", { name: "Bibliographic catalog", exact: true })
    .click();
  await expect
    .poll(() => {
      const params = new URL(page.url()).searchParams;
      return [params.get("shelf"), params.get("period"), params.get("q")];
    })
    .toEqual(["bibliography", "contemporary", "Cory"]);
});

test("protected contemporary Kazakh books expose official access without claiming local full text", async ({
  page,
  request,
}) => {
  const response = await request.get(
    "/api/books?shelf=bibliography&genre=contemporary-literature&language=kk&pageSize=48",
  );
  expect(response.ok()).toBe(true);
  const { data } = await response.json();
  const book = data.find(
    (entry: { readingAvailability: string; officialAccessLinks?: unknown[] }) =>
      entry.readingAvailability === "METADATA_ONLY" &&
      entry.officialAccessLinks?.length,
  );
  expect(
    book,
    "At least one verified official Kazakh access record must be imported",
  ).toBeTruthy();
  await page.goto(`/en/books/${book.slug}`);
  await expect(
    page.getByRole("heading", { name: book.title, exact: true, level: 1 }),
  ).toBeVisible();
  const official = page.getByRole("region", {
    name: "Book on the official site",
    exact: true,
  });
  await expect(official).toBeVisible();
  for (const link of book.officialAccessLinks) {
    const anchor = official.getByRole("link", {
      name: `${link.kind === "READ" ? "Read" : "Buy"} on the official site · ${link.label}`,
      exact: true,
    });
    await expect(anchor).toHaveAttribute("href", link.url);
    await expect(anchor).toHaveAttribute("rel", "noopener noreferrer");
  }
  await expect(page.locator(`a[href^="/en/read/${book.id}"]`)).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
});
