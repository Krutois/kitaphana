import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { invokeImportWorker } from "./imports-worker";
import {
  readerAction,
  createFixtureUser,
  deleteFixtureUser,
  qaDatabase,
  testBaseURL,
} from "./fixtures";

test.afterAll(async () => {
  await qaDatabase.$disconnect();
});

test("admin import dashboard queues real work, reports persisted progress and retries a failed job item", async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const user = await createFixtureUser(context.request, "ADMIN");
  let jobId: string | undefined;
  try {
    await page.goto("/en/admin/books");
    await page
      .getByRole("button", { name: "Book import", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "Import source", exact: true })
      .selectOption("GUTENBERG");
    await page
      .getByRole("combobox", { name: "Import mode", exact: true })
      .selectOption("METADATA");
    await page
      .getByRole("spinbutton", { name: "Record limit", exact: true })
      .fill("1");
    const created = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/admin/imports" &&
        response.request().method() === "POST",
    );
    await page
      .getByRole("button", { name: "Start import", exact: true })
      .click();
    const response = await created;
    expect(response.status()).toBe(201);
    jobId = (await response.json()).data.id;
    const panel = page.locator(".import-job-panel");
    await expect(panel).toContainText(jobId!);
    await expect(panel.locator(".import-status")).toHaveText(
      "Waiting for processing",
    );
    await expect(
      panel.getByRole("progressbar", { name: "Processed", exact: true }),
    ).toHaveAttribute("value", "0");
    await panel.getByRole("button", { name: "Pause", exact: true }).click();
    await expect(panel.locator(".import-status")).toHaveText("Paused");
    expect(
      (await qaDatabase.importJob.findUniqueOrThrow({ where: { id: jobId } }))
        .status,
    ).toBe("PAUSED");
    await invokeImportWorker(jobId!);
    const pausedJob = await qaDatabase.importJob.findUniqueOrThrow({
      where: { id: jobId },
    });
    expect(pausedJob.status).toBe("PAUSED");
    expect(pausedJob.processedCount).toBe(0);
    await expect(
      panel.getByRole("progressbar", { name: "Processed", exact: true }),
    ).toHaveAttribute("value", "0");
    await panel.getByRole("button", { name: "Resume", exact: true }).click();
    await expect(panel.locator(".import-status")).toHaveText(
      "Waiting for processing",
    );
    await invokeImportWorker(jobId!);
    await expect(panel.locator(".import-status")).toHaveText("Completed", {
      timeout: 15_000,
    });
    await expect(
      panel.getByRole("progressbar", { name: "Processed", exact: true }),
    ).toHaveAttribute("value", "1");
    const item = await qaDatabase.importItem.findFirstOrThrow({
      where: { jobId },
    });
    await qaDatabase.importItem.update({
      where: { id: item.id },
      data: {
        status: "FAILED",
        errorCode: "QA_RETRY_UI_STATE",
        errorMessage:
          "Test-owned job state for exercising the actual Retry button",
      },
    });
    await qaDatabase.importJob.update({
      where: { id: jobId },
      data: { status: "PARTIAL", failureCount: 1, duplicateCount: 0 },
    });
    await panel.locator(".import-panel-heading button").first().click();
    await expect(panel).toContainText("QA_RETRY_UI_STATE");
    await panel
      .getByRole("button", { name: "Retry failed records", exact: true })
      .click();
    await expect(panel.locator(".import-status")).toHaveText(
      "Waiting for processing",
    );
    await invokeImportWorker(jobId!);
    await expect(panel.locator(".import-status")).toHaveText("Completed", {
      timeout: 15_000,
    });
    await expect(panel).toContainText("No failed records in this import.");
    await page
      .getByRole("button", { name: "Import history", exact: true })
      .click();
    await expect(page.locator(".import-history-list")).toContainText(
      "Duplicates: 1",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
  } finally {
    if (jobId) await qaDatabase.importJob.deleteMany({ where: { id: jobId } });
    await deleteFixtureUser(user.id);
  }
});

test("a genuine Gutenberg edition exposes its source and actual chapters, settings and saved reading position", async ({
  page,
  context,
  browser,
}, testInfo) => {
  test.setTimeout(150_000);
  const user = await createFixtureUser(context.request);
  try {
    const source = await qaDatabase.bookSource.findUniqueOrThrow({
      where: {
        provider_externalId: { provider: "GUTENBERG", externalId: "11" },
      },
      include: { book: true },
    });
    const detailResponse = await context.request.get(
      `/api/books/${source.book.slug}`,
    );
    expect(detailResponse.ok()).toBeTruthy();
    const book = (await detailResponse.json()).data;
    const epub = book.files.find(
      (file: { format: string }) => file.format === "EPUB",
    );
    expect(
      epub,
      "The approved original Alice EPUB must be imported before this slice test",
    ).toBeTruthy();
    const manifest = JSON.parse(
      await readFile("data/sources/gutenberg.json", "utf8"),
    );
    const original = manifest.records.find(
      (record: { externalId: string }) => record.externalId === "11",
    );
    const approved = original.files.find(
      (file: { format: string }) => file.format === "EPUB",
    );
    const bytes = await context.request.get(`/api/files/${epub.id}`);
    expect(bytes.ok()).toBeTruthy();
    expect(
      createHash("sha256")
        .update(await bytes.body())
        .digest("hex"),
    ).toBe(approved.sha256);
    await page.goto(`/en/books/${source.book.slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Alice",
    );
    await expect(
      page.locator('a[href="https://www.gutenberg.org/ebooks/11"]').first(),
    ).toBeVisible();
    await page
      .getByRole("main")
      .getByRole("link", { name: "Start reading", exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/en/read/${book.id}`));
    await expect(
      page.getByRole("button", { name: "Next", exact: true }),
    ).toBeVisible({ timeout: 40_000 });
    await readerAction(page, "Contents");
    const toc = page.locator(".reader-toc");
    const firstChapter = toc.getByRole("button", {
      name: /Down the Rabbit.Hole/i,
    });
    await expect(firstChapter).toHaveCount(1);
    await firstChapter.click();
    const readingBody = page
      .frameLocator(".reader-viewport iframe")
      .first()
      .locator("body");
    await expect(readingBody).toContainText(
      /Alice was beginning to get very tired/i,
    );
    await expect
      .poll(async () => {
        const progress = (
          await (await context.request.get(`/api/progress/${book.id}`)).json()
        ).data;
        return Boolean(progress?.epubCfi?.startsWith("epubcfi("));
      })
      .toBe(true);
    const before = (
      await (await context.request.get(`/api/progress/${book.id}`)).json()
    ).data;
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
    const fontSize = page.getByRole("slider", { name: /^Font size/ });
    const oldSize = Number(await fontSize.inputValue());
    await fontSize.focus();
    await fontSize.press("ArrowRight");
    await fontSize.press("ArrowRight");
    await expect(fontSize).toHaveValue(String(oldSize + 2));
    await expect
      .poll(() =>
        readingBody.evaluate((element) => getComputedStyle(element).fontSize),
      )
      .toBe(`${oldSize + 2}px`);
    await page
      .getByRole("combobox", { name: /^Typeface/ })
      .selectOption("sans-serif");
    await expect
      .poll(() =>
        readingBody.evaluate((element) => getComputedStyle(element).fontFamily),
      )
      .toContain("sans-serif");
    await page.locator(".reader-panel select").first().selectOption("sepia");
    await expect
      .poll(() =>
        readingBody.evaluate(
          (element) => getComputedStyle(element).backgroundColor,
        ),
      )
      .toBe("rgb(239, 228, 206)");
    await readerAction(page, "Reading settings");
    const previousViewport = page.viewportSize();
    await page.setViewportSize(
      testInfo.project.name === "mobile"
        ? { width: 430, height: 820 }
        : { width: 1024, height: 800 },
    );
    await expect
      .poll(async () => {
        const progress = (
          await (await context.request.get(`/api/progress/${book.id}`)).json()
        ).data;
        return Boolean(
          progress?.epubCfi?.split("!")[0] === before.epubCfi.split("!")[0] &&
          Math.abs(progress.progressPercent - before.progressPercent) < 4,
        );
      })
      .toBe(true);
    expect(
      (await (await context.request.get(`/api/bookmarks/${book.id}`)).json())
        .data[0].epubCfi,
    ).toBe(mark.epubCfi);
    if (previousViewport) await page.setViewportSize(previousViewport);

    if (await page.evaluate(() => document.fullscreenEnabled)) {
      await readerAction(page, "Fullscreen");
      await expect
        .poll(() => page.evaluate(() => Boolean(document.fullscreenElement)))
        .toBe(true);
      await readerAction(page, "Exit fullscreen");
      await expect
        .poll(() => page.evaluate(() => Boolean(document.fullscreenElement)))
        .toBe(false);
    }
    // Select the actual chapter through its original TOC, then return focus to text.
    await readerAction(page, "Contents");
    await page
      .locator(".reader-toc")
      .getByRole("button", { name: /Pool of Tears/i })
      .click();
    await expect(readingBody).toContainText(/Pool of Tears/i);
    await expect
      .poll(
        async () =>
          (await (await context.request.get(`/api/progress/${book.id}`)).json())
            .data?.epubCfi,
      )
      .not.toBe(before.epubCfi);
    const navigated = (
      await (await context.request.get(`/api/progress/${book.id}`)).json()
    ).data;
    if (testInfo.project.name === "mobile") {
      await page
        .locator(".reader-viewport iframe")
        .first()
        .scrollIntoViewIfNeeded();
      const bounds = await page
        .locator(".reader-viewport iframe")
        .first()
        .boundingBox();
      expect(bounds).toBeTruthy();
      const session = await context.newCDPSession(page);
      try {
        // EPUB columns extend the iframe beyond the visible viewport.
        const visibleLeft = Math.max(0, bounds!.x);
        const visibleRight = Math.min(
          page.viewportSize()!.width,
          bounds!.x + bounds!.width,
        );
        expect(visibleRight - visibleLeft).toBeGreaterThan(150);
        const x = visibleLeft + (visibleRight - visibleLeft) * 0.8;
        const y = bounds!.y + Math.min(150, bounds!.height / 2);
        expect(
          await page.evaluate(
            ({ x, y }) => document.elementFromPoint(x, y)?.tagName,
            { x, y },
          ),
        ).toBe("IFRAME");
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
      await expect
        .poll(
          async () =>
            (
              await (
                await context.request.get(`/api/progress/${book.id}`)
              ).json()
            ).data?.epubCfi,
        )
        .not.toBe(navigated.epubCfi);
    } else {
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await expect
        .poll(
          async () =>
            (
              await (
                await context.request.get(`/api/progress/${book.id}`)
              ).json()
            ).data?.epubCfi,
        )
        .not.toBe(navigated.epubCfi);
    }
    const saved = (
      await (await context.request.get(`/api/progress/${book.id}`)).json()
    ).data;
    const other = await browser.newContext({
      baseURL: testBaseURL,
      storageState: await context.storageState(),
    });
    try {
      const otherPage = await other.newPage();
      await otherPage.goto(`/en/read/${book.id}`);
      await expect(
        otherPage.getByRole("button", { name: "Next", exact: true }),
      ).toBeVisible({ timeout: 40_000 });
      await expect
        .poll(async () => {
          const progress = (
            await (await other.request.get(`/api/progress/${book.id}`)).json()
          ).data;
          return Boolean(
            progress?.epubCfi?.split("!")[0] === saved.epubCfi.split("!")[0] &&
            Math.abs(progress.progressPercent - saved.progressPercent) < 4,
          );
        })
        .toBe(true);
      expect(
        (await (await other.request.get(`/api/bookmarks/${book.id}`)).json())
          .data,
      ).toHaveLength(1);
    } finally {
      await other.close();
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
  } finally {
    await deleteFixtureUser(user.id);
  }
});

test("metadata-only records never advertise or serve unauthorized reading files", async ({
  page,
  context,
}) => {
  const book = await qaDatabase.book.findFirstOrThrow({
    where: { visibility: "PUBLISHED", readingAvailability: "METADATA_ONLY" },
  });
  await page.goto(`/en/books/${book.slug}`);
  await expect(
    page
      .getByRole("main")
      .getByRole("link", { name: "Start reading", exact: true }),
  ).toHaveCount(0);
  const user = await createFixtureUser(context.request);
  try {
    expect((await context.request.get(`/api/reader/${book.id}`)).status()).toBe(
      403,
    );
  } finally {
    await deleteFixtureUser(user.id);
  }
});

test("a genuine approved source PDF renders its original pages and restores a real page number", async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(120_000);
  const source = await qaDatabase.bookSource.findUniqueOrThrow({
    where: {
      provider_externalId: { provider: "GUTENBERG", externalId: "21076" },
    },
    include: { book: true },
  });
  const user = await createFixtureUser(context.request);
  try {
    const detail = (
      await (await context.request.get(`/api/books/${source.book.slug}`)).json()
    ).data;
    const file = detail.files.find(
      (value: { format: string }) => value.format === "PDF",
    );
    expect(
      file,
      "Real PG21076 PDF must be approved and imported, not replaced with the development sample",
    ).toBeTruthy();
    await page.goto(`/en/read/${source.bookId}`);
    const format = page.getByRole("combobox", { name: "Format", exact: true });
    if (await format.count()) await format.selectOption(file.id);
    const canvas = page.locator("canvas.reader-pdf");
    await expect(canvas).toBeVisible({ timeout: 40_000 });
    await expect
      .poll(() =>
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
          (
            await (
              await context.request.get(`/api/progress/${source.bookId}`)
            ).json()
          ).data?.pdfPage,
      )
      .toBe(2);
    const other = await browser.newContext({
      baseURL: testBaseURL,
      storageState: await context.storageState(),
    });
    try {
      const otherPage = await other.newPage();
      await otherPage.goto(`/en/read/${source.bookId}`);
      await expect(
        otherPage.getByRole("spinbutton", { name: /^Page/ }),
      ).toHaveValue("2");
      await expect(otherPage.locator("canvas.reader-pdf")).toBeVisible();
    } finally {
      await other.close();
    }
  } finally {
    await deleteFixtureUser(user.id);
  }
});
