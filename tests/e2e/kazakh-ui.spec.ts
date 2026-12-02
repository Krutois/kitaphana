import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import {
  readerAction,
  createFixtureUser,
  deleteFixtureUser,
  qaDatabase,
} from "./fixtures";
import {
  kazakhManifest,
  normalizedText,
  type KazakhRecord,
} from "./kazakh-data";

test.afterAll(async () => qaDatabase.$disconnect());

async function importedBook(record: KazakhRecord) {
  return (
    await qaDatabase.bookSource.findUniqueOrThrow({
      where: {
        provider_externalId: {
          provider: "KAZAKH_VERIFIED",
          externalId: record.externalId,
        },
      },
      select: { book: { select: { id: true, slug: true } } },
    })
  ).book;
}

test("two actual Kazakh works display complete source verses, original TOC headings and readable typography", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(150_000);
  const records = (await kazakhManifest()).records.filter(
    (record) => record.rights.status === "AUTHORIZED" && record.files.length,
  );
  expect(records.length).toBeGreaterThanOrEqual(20);
  const user = await createFixtureUser(context.request);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    const selected = [
      records.find((record) => !record.title.includes("Кел, балалар")) ??
        records[0],
      records.find((record) => record.title.includes("Кел, балалар")) ??
        records[1],
    ];
    for (const record of selected) {
      const book = await importedBook(record);
      await page.goto(`/en/books/${book.slug}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        record.title,
      );
      await page
        .getByRole("main")
        .getByRole("link", { name: "Start reading", exact: true })
        .click();
      await expect(
        page.getByRole("button", { name: "Next", exact: true }),
      ).toBeVisible({ timeout: 40_000 });
      await readerAction(page, "Contents");
      await page
        .locator(".reader-toc")
        .getByRole("button", { name: record.title, exact: true })
        .click();
      const frame = page.frameLocator(".reader-viewport iframe").first();
      const work = frame.locator("#work-source");
      await expect(work).toBeAttached();
      const expected = await readFile(
        String(record.rawMetadata?.sourceTextFile),
        "utf8",
      );
      expect(
        normalizedText(
          (await work.locator("p.stanza").allInnerTexts()).join("\n\n"),
        ),
      ).toBe(normalizedText(expected));
      await expect
        .poll(() =>
          work
            .locator(".stanza")
            .first()
            .evaluate((element) => getComputedStyle(element).textIndent),
        )
        .toBe("0px");
      const typography = await work.evaluate((element) => ({
        font: getComputedStyle(element).fontFamily,
        line: getComputedStyle(element).lineHeight,
        fontSize: getComputedStyle(element).fontSize,
      }));
      expect(typography.font).toMatch(
        /Cambria|Noto Serif|Times New Roman|DejaVu Serif/i,
      );
      expect(parseFloat(typography.line)).toBeGreaterThan(
        parseFloat(typography.fontSize),
      );
      expect(
        await frame
          .locator("body")
          .evaluate(() => document.fonts.check('20px "Cambria"', "ӘҒҚҢӨҰҮҺІ")),
      ).toBe(true);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
    }
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect
      .poll(async () => {
        const viewport = (await page
          .locator(".reader-viewport")
          .boundingBox())!;
        const stanzas = page
          .frameLocator(".reader-viewport iframe")
          .first()
          .locator(".stanza");
        for (let index = 0; index < (await stanzas.count()); index++) {
          const bounds = await stanzas.nth(index).boundingBox();
          if (
            bounds &&
            bounds.x < viewport.x + viewport.width &&
            bounds.x + bounds.width > viewport.x &&
            bounds.y < viewport.y + viewport.height &&
            bounds.y + bounds.height > viewport.y &&
            (await stanzas.nth(index).innerText()).trim().length > 10
          )
            return true;
        }
        return false;
      })
      .toBe(true);
    await page.screenshot({
      path: `.local/kazakh-reader-${testInfo.project.name}.png`,
      fullPage: true,
    });
    expect(errors).toEqual([]);
  } finally {
    await deleteFixtureUser(user.id);
  }
});

test("Kazakh homepage recommendations and seven category links use actual catalog records", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/kk");
  const section = page.locator(".kazakh-poetry-section");
  await expect(section.locator(".book-card")).toHaveCount(6);
  const bookPaths = await section
    .locator('a[href*="/books/"]')
    .evaluateAll((links) => [
      ...new Set(links.map((link) => link.getAttribute("href")!)),
    ]);
  expect(bookPaths).toHaveLength(6);
  for (const bookPath of bookPaths) {
    const slug = decodeURIComponent(bookPath.split("/books/")[1]);
    const response = await context.request.get(
      `/api/books/${encodeURIComponent(slug)}`,
    );
    expect(response.ok()).toBe(true);
    const book = (await response.json()).data;
    await response.dispose();
    expect(book.languageCode).toBe("kk");
    expect(book.readingAvailability).toBe("AVAILABLE");
    expect(book.files.length).toBeGreaterThan(0);
  }
  await page.goto("/kk/collections/kazakh-literature");
  const categories = page.locator(".category-list .category-chip");
  await expect(categories).toHaveCount(7);
  const hrefs = await categories.evaluateAll((links) =>
    links.map((link) => link.getAttribute("href")!),
  );
  expect(new Set(hrefs).size).toBe(7);
  for (const href of hrefs) {
    const url = new URL(href, "http://127.0.0.1:3000");
    expect(url.searchParams.get("language")).toBe("kk");
    expect(url.searchParams.get("genre")).toMatch(/^kazakh-/);
    const response = await context.request.get(
      `/api/books?${url.searchParams}`,
    );
    expect(response.ok()).toBe(true);
    const result = await response.json();
    await response.dispose();
    expect(
      result.data.every(
        (book: { languageCode: string; genres: { slug: string }[] }) =>
          book.languageCode === "kk" &&
          book.genres.some(
            (genre) => genre.slug === url.searchParams.get("genre"),
          ),
      ),
    ).toBe(true);
  }
  await page.waitForTimeout(300);
  expect(errors).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
});

test("a real Kazakh poem supports page turning, themes, font settings, bookmarks and reload resume", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(150_000);
  const records = (await kazakhManifest()).records;
  const record =
    records.find((item) => item.title.includes("Кел, балалар")) ?? records[0];
  const book = await importedBook(record);
  const user = await createFixtureUser(context.request);
  const progress = async () =>
    (await (await context.request.get(`/api/progress/${book.id}`)).json()).data;
  try {
    await page.goto(`/en/read/${book.id}`);
    await expect(
      page.getByRole("button", { name: "Next", exact: true }),
    ).toBeVisible({ timeout: 40_000 });
    await readerAction(page, "Contents");
    await page
      .locator(".reader-toc")
      .getByRole("button", { name: record.title, exact: true })
      .click();
    const body = page
      .frameLocator(".reader-viewport iframe")
      .first()
      .locator("body");
    await expect
      .poll(async () => Boolean((await progress())?.epubCfi))
      .toBe(true);
    await readerAction(page, "Bookmarks");
    await page
      .getByRole("button", { name: "Add bookmark", exact: true })
      .click();
    await expect
      .poll(
        async () =>
          (
            await (
              await context.request.get(`/api/bookmarks/${book.id}`)
            ).json()
          ).data.length,
      )
      .toBe(1);
    const mark = (
      await (await context.request.get(`/api/bookmarks/${book.id}`)).json()
    ).data[0];
    expect(mark.epubCfi).toMatch(/^epubcfi\(/);
    await readerAction(page, "Reading settings");
    const size = page.getByRole("slider", { name: /^Font size/ });
    await size.focus();
    await size.press("End");
    await expect(size).toHaveValue("32");
    await expect
      .poll(() =>
        body.evaluate((element) => getComputedStyle(element).fontSize),
      )
      .toBe("32px");
    const lineHeight = page.getByRole("slider", { name: /^Line height/ });
    await lineHeight.focus();
    await lineHeight.press("End");
    await expect(lineHeight).toHaveValue("2.4");
    await expect
      .poll(() =>
        body
          .locator(".stanza")
          .first()
          .evaluate(
            (element) =>
              parseFloat(getComputedStyle(element).lineHeight) /
              parseFloat(getComputedStyle(element).fontSize),
          ),
      )
      .toBeCloseTo(2.4, 2);
    await page.locator(".reader-panel select").first().selectOption("sepia");
    await expect
      .poll(() =>
        body.evaluate((element) => getComputedStyle(element).backgroundColor),
      )
      .toBe("rgb(239, 228, 206)");
    await page.locator(".reader-panel select").first().selectOption("dark");
    await expect
      .poll(() =>
        body.evaluate((element) => getComputedStyle(element).backgroundColor),
      )
      .toBe("rgb(18, 18, 24)");
    await page.locator(".reader-panel select").first().selectOption("light");
    await expect
      .poll(() =>
        body.evaluate((element) => getComputedStyle(element).backgroundColor),
      )
      .toBe("rgb(250, 248, 243)");
    await readerAction(page, "Reading settings");
    const before = await progress();
    if (testInfo.project.name === "mobile") {
      const frame = page.locator(".reader-viewport iframe").first();
      await frame.scrollIntoViewIfNeeded();
      const bounds = (await frame.boundingBox())!;
      const left = Math.max(0, bounds.x),
        right = Math.min(page.viewportSize()!.width, bounds.x + bounds.width);
      expect(right - left).toBeGreaterThan(150);
      const x = left + (right - left) * 0.8,
        y = bounds.y + Math.min(150, bounds.height / 2);
      expect(
        await page.evaluate(
          ({ x, y }) => document.elementFromPoint(x, y)?.tagName,
          { x, y },
        ),
      ).toBe("IFRAME");
      const session = await context.newCDPSession(page);
      try {
        await session.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x, y }],
        });
        await session.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: x - 110, y: y + 3 }],
        });
        await session.send("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });
      } finally {
        await session.detach();
      }
    } else {
      await page.getByRole("button", { name: "Next", exact: true }).click();
    }
    await expect
      .poll(async () => (await progress())?.epubCfi)
      .not.toBe(before.epubCfi);
    const saved = await progress();
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Next", exact: true }),
    ).toBeVisible({ timeout: 40_000 });
    await expect
      .poll(async () => (await progress())?.epubCfi)
      .toBe(saved.epubCfi);
    expect(
      (await (await context.request.get(`/api/bookmarks/${book.id}`)).json())
        .data[0].epubCfi,
    ).toBe(mark.epubCfi);
    await readerAction(page, "Bookmarks");
    await page.locator(".reader-panel li").getByRole("button").first().click();
    await expect
      .poll(async () => (await progress())?.epubCfi)
      .toBe(mark.epubCfi);
  } finally {
    await deleteFixtureUser(user.id);
  }
});
