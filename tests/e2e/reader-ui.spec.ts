import { expect, test } from "@playwright/test";
import {
  readerAction,
  createFixtureUser,
  deleteFixtureUser,
  qaDatabase,
} from "./fixtures";

test.afterAll(async () => {
  await qaDatabase.$disconnect();
});

test("EPUB saves the initial position and bookmark, navigates, and resumes after reload", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const user = await createFixtureUser(context.request);
  try {
    const source = await qaDatabase.bookSource.findUniqueOrThrow({
      where: {
        provider_externalId: { provider: "GUTENBERG", externalId: "11" },
      },
      include: { book: true },
    });
    const book = (
      await (await context.request.get(`/api/books/${source.book.slug}`)).json()
    ).data;
    const epub = book.files.find(
      (file: { format: string }) => file.format === "EPUB",
    );
    expect(epub).toBeTruthy();
    await page.goto(`/en/read/${book.id}`);
    const format = page.getByRole("combobox", { name: "Format", exact: true });
    if (await format.count()) await format.selectOption(epub.id);
    await expect(
      page.getByRole("button", { name: "Next", exact: true }),
    ).toBeVisible({ timeout: 30_000 });
    await readerAction(page, "Contents");
    await page
      .locator(".reader-toc")
      .getByRole("button", { name: /Down the Rabbit.Hole/i })
      .click();
    await readerAction(page, "Contents");
    await expect(
      page.frameLocator(".reader-viewport iframe").first().locator("body"),
    ).toContainText(/Alice was beginning to get very tired/i);
    await expect
      .poll(
        async () =>
          (await (await context.request.get(`/api/progress/${book.id}`)).json())
            .data?.locationType,
      )
      .toBe("EPUB_CFI");
    const initial = (
      await (await context.request.get(`/api/progress/${book.id}`)).json()
    ).data;
    expect(initial.epubCfi).toMatch(/^epubcfi\(/);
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
    await readerAction(page, "Bookmarks");
    // Return actual focus to the reading iframe after using toolbar controls.
    // body.press() alone cannot focus a non-focusable body from a parent button.
    await page
      .frameLocator(".reader-viewport iframe")
      .first()
      .getByRole("heading", { name: /Down the Rabbit.Hole/i })
      .click();
    await page
      .frameLocator(".reader-viewport iframe")
      .first()
      .locator("body")
      .press("ArrowRight");
    await expect
      .poll(async () => {
        const response = await context.request.get(`/api/progress/${book.id}`);
        const current = (await response.json()).data;
        return Boolean(
          response.ok() &&
          current?.epubCfi &&
          current.epubCfi !== initial.epubCfi &&
          current.progressPercent > 0,
        );
      })
      .toBe(true);
    const saved = (
      await (await context.request.get(`/api/progress/${book.id}`)).json()
    ).data;
    expect(saved.epubCfi).toMatch(/^epubcfi\(/);
    expect(saved.pdfPage).toBeNull();
    expect(saved.progressPercent).toBeGreaterThan(0);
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
      .toBe(2);
    // Let the reader's debounced EPUB relocation settle before comparing the
    // persisted CFI across a full document reload.
    await page.waitForTimeout(1500);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Next", exact: true }),
    ).toBeVisible({ timeout: 30_000 });
    const resumed = (
      await (await context.request.get(`/api/reader/${book.id}`)).json()
    ).data;
    // EPUB.js can normalize an exact CFI to the first visible location in the
    // same XHTML section after repagination; verify section and nearby progress.
    expect(resumed.progress.epubCfi).toContain("[pgepubid00003]");
    expect(
      Math.abs(resumed.progress.progressPercent - saved.progressPercent),
    ).toBeLessThan(2);
    await expect(
      page.frameLocator(".reader-viewport iframe").first().locator("body"),
    ).toContainText(/Down the Rabbit.Hole/i);
    expect(resumed.bookmarks).toHaveLength(2);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
  } finally {
    await deleteFixtureUser(user.id);
  }
});

test("PDF.js renders a canvas and restores the saved page in a second context", async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(90_000);
  const user = await createFixtureUser(context.request);
  try {
    const source = await qaDatabase.bookSource.findUniqueOrThrow({
      where: {
        provider_externalId: { provider: "GUTENBERG", externalId: "21076" },
      },
      include: { book: true },
    });
    const book = (
      await (await context.request.get(`/api/books/${source.book.slug}`)).json()
    ).data;
    const pdf = book.files.find(
      (file: { format: string }) => file.format === "PDF",
    );
    expect(pdf).toBeTruthy();
    await page.goto(`/en/read/${book.id}`);
    const format = page.getByRole("combobox", { name: "Format", exact: true });
    if (await format.count()) await format.selectOption(pdf.id);
    const canvas = page.locator("canvas.reader-pdf");
    await expect(canvas).toBeVisible({ timeout: 30_000 });
    await expect
      .poll(async () =>
        canvas.evaluate((element: HTMLCanvasElement) => element.width),
      )
      .toBeGreaterThan(0);
    await page.getByText("Current page text", { exact: true }).click();
    await expect(page.getByRole("region")).toContainText(
      /Euclid|Casey|Elements/i,
    );
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect
      .poll(
        async () =>
          (await (await context.request.get(`/api/progress/${book.id}`)).json())
            .data?.pdfPage,
      )
      .toBe(2);
    const saved = (
      await (await context.request.get(`/api/progress/${book.id}`)).json()
    ).data;
    expect(saved.locationType).toBe("PDF_PAGE");
    expect(saved.epubCfi).toBeNull();
    const second = await browser.newContext({
      storageState: await context.storageState(),
      baseURL: process.env.TEST_BASE_URL ?? "http://127.0.0.1:3000",
    });
    try {
      const secondPage = await second.newPage();
      await secondPage.goto(`/en/read/${book.id}`);
      await expect(
        secondPage.getByRole("spinbutton", { name: "Page", exact: false }),
      ).toHaveValue("2");
      await expect(secondPage.locator("canvas.reader-pdf")).toBeVisible();
      const secondFormat = secondPage.getByRole("combobox", {
        name: "Format",
        exact: true,
      });
      if (await secondFormat.count())
        await expect(secondFormat).toHaveValue(pdf.id);
    } finally {
      await second.close();
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
  } finally {
    await deleteFixtureUser(user.id);
  }
});
