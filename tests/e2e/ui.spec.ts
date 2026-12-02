import { expect, test } from "@playwright/test";

test("public pages render in all three locales without horizontal overflow", async ({
  page,
}, testInfo) => {
  const hydrationErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /hydrat/i.test(message.text()))
      hydrationErrors.push(message.text());
  });
  page.on("pageerror", (error) =>
    hydrationErrors.push(`${page.url()}: ${error.message}`),
  );
  for (const locale of ["kk", "ru", "en"]) {
    const response = await page.goto(`/${locale}`);
    expect(response?.ok(), locale).toBeTruthy();
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await page.waitForFunction(() =>
      Boolean(document.documentElement.dataset.theme),
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
      locale,
    ).toBe(true);
    if (locale === "kk") {
      const previousViewport = page.viewportSize();
      await page.setViewportSize(
        testInfo.project.name === "desktop"
          ? { width: 1440, height: 1000 }
          : { width: 390, height: 844 },
      );
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      await page.screenshot({
        path: `docs/screenshots/home-${testInfo.project.name}.png`,
        fullPage: true,
        animations: "disabled",
      });
      if (previousViewport) await page.setViewportSize(previousViewport);
    }
  }
  expect(
    hydrationErrors,
    "Public pages must hydrate without React errors",
  ).toEqual([]);
});

test("home and catalog fit a 320px viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  for (const path of ["/kk", "/kk/catalog"]) {
    const response = await page.goto(path);
    expect(response?.ok(), path).toBeTruthy();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
      path,
    ).toBe(true);
  }
});

test("catalog exposes real book links and a usable empty state", async ({
  page,
}) => {
  const response = await page.goto("/en/catalog");
  expect(response?.ok()).toBeTruthy();
  await expect(page.getByRole("main")).toBeVisible();
  const bookLinks = page.locator('main a[href*="/books/"]');
  await expect(bookLinks.first()).toBeVisible();
  await bookLinks.first().click();
  await expect(page).toHaveURL(/\/en\/books\//);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);
  await page.goto("/en/catalog?q=qa-no-such-book-90c9dd00");
  await expect(page.locator('main a[href*="/books/"]')).toHaveCount(0);
  await expect(page.getByRole("main")).toContainText(/no|empty|found|nothing/i);
});

test("account pages protect anonymous visitors", async ({ page }) => {
  for (const path of ["/en/library", "/en/profile", "/en/admin"]) {
    await page.goto(path);
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.getByRole("main")).toContainText(
      /sign in|log in|permission|access/i,
    );
  }
});

test("debounced search and genre filtering preserve both shareable URL parameters", async ({
  page,
}, testInfo) => {
  await page.goto("/en/catalog");
  await page
    .getByRole("searchbox", { name: "Search", exact: true })
    .fill("Alice");
  if (testInfo.project.name === "mobile") {
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await page
      .getByRole("dialog")
      .getByRole("combobox", { name: "Genre", exact: true })
      .selectOption("fantasy");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Close", exact: true })
      .click();
  } else {
    await page
      .getByRole("combobox", { name: "Genre", exact: true })
      .selectOption("fantasy");
  }
  await expect
    .poll(() => {
      const query = new URL(page.url()).searchParams;
      return { q: query.get("q"), genre: query.get("genre") };
    })
    .toEqual({ q: "Alice", genre: "fantasy" });
  await expect(
    page
      .locator(
        'main a[href="/en/books/alice-s-adventures-in-wonderland-pg-11"]',
      )
      .first(),
  ).toBeVisible();
});
