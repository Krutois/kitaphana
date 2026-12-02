import { expect, test, type Page } from "@playwright/test";
import {
  createFixtureUser,
  deleteFixtureUser,
  qaDatabase,
  testBaseURL,
} from "./fixtures";
import { kazakhManifest } from "./kazakh-data";

test.afterAll(async () => qaDatabase.$disconnect());
async function sourceBook(externalId: string) {
  return (
    await qaDatabase.bookSource.findUniqueOrThrow({
      where: { provider_externalId: { provider: "GUTENBERG", externalId } },
      include: { book: true },
    })
  ).book;
}
async function tool(page: Page, label: string) {
  const button = page.getByRole("button", { name: label, exact: true });
  if (!(await button.isVisible()))
    await page
      .getByRole("button", { name: "Reading tools", exact: true })
      .click();
  await button.click();
}
async function pageNumber(page: Page, value: number) {
  const input = page.getByRole("spinbutton", { name: /^Page\b/ });
  await input.fill(String(value));
  await input.press("Tab");
}

async function sourceLineVisible(page: Page, line: string) {
  return page.evaluate((line) => {
    const host = document.querySelector<HTMLIFrameElement>(
      ".reader-viewport iframe",
    );
    const clip = document
      .querySelector(".reader-viewport")
      ?.getBoundingClientRect();
    const doc = host?.contentDocument;
    const work = doc?.querySelector("#work-source");
    if (!host || !doc || !work || !clip) return false;
    const iterator = doc.createTreeWalker(work, NodeFilter.SHOW_TEXT);
    const frame = host.getBoundingClientRect();
    for (let node = iterator.nextNode(); node; node = iterator.nextNode()) {
      const start = node.textContent?.indexOf(line) ?? -1;
      if (start < 0) continue;
      const range = doc.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + line.length);
      if (
        [...range.getClientRects()].some(
          (rect) =>
            rect.left + frame.left < Math.min(clip.right, innerWidth) &&
            rect.right + frame.left > Math.max(0, clip.left) &&
            rect.top + frame.top < clip.bottom &&
            rect.bottom + frame.top > clip.top,
        )
      )
        return true;
    }
    return false;
  }, line);
}

test("rapid bookmark activation sends one real mutation", async ({
  page,
  context,
}) => {
  const user = await createFixtureUser(context.request);
  const book = await sourceBook("11");
  let writes = 0;
  try {
    await page.goto(`/en/read/${book.id}`);
    await expect
      .poll(
        async () =>
          (await (await context.request.get(`/api/progress/${book.id}`)).json())
            .data?.epubCfi,
      )
      .toMatch(/^epubcfi\(/);
    await page.route(`**/api/bookmarks/${book.id}`, async (route) => {
      if (route.request().method() === "POST") {
        writes++;
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
      await route.continue();
    });
    await tool(page, "Bookmarks");
    const add = page.getByRole("button", { name: "Add bookmark", exact: true });
    await expect(add).toBeEnabled();
    await add.evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
    await expect(add).toBeDisabled();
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
    await expect(add).toBeEnabled();
    expect(writes).toBe(1);
  } finally {
    await deleteFixtureUser(user.id);
  }
});

test("OLED, real chapter actions and keyboard focus mode preserve genuine EPUB reading", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  const user = await createFixtureUser(context.request);
  const book = await sourceBook("11");
  try {
    await page.goto(`/en/read/${book.id}`);
    const frame = page.frameLocator(".reader-viewport iframe").first();
    await expect(frame.locator("body")).toBeVisible({ timeout: 40000 });
    await tool(page, "Contents");
    await page
      .locator(".reader-toc")
      .getByRole("button", { name: /Down the Rabbit.Hole/ })
      .click();
    await tool(page, "Contents");
    await expect(frame.locator("body")).toContainText("Alice was beginning");
    await page
      .getByRole("button", { name: "Next chapter", exact: true })
      .click();
    await expect(frame.locator("body")).toContainText(/Pool of Tears/i);
    await page
      .getByRole("button", { name: "Previous chapter", exact: true })
      .click();
    await expect(frame.locator("body")).toContainText(/Down the Rabbit.Hole/i);
    await tool(page, "Reading settings");
    const theme = page
      .getByRole("combobox")
      .filter({ has: page.locator('option[value="oled"]') });
    await theme.selectOption("oled");
    await expect
      .poll(() =>
        frame
          .locator("body")
          .evaluate((element) => getComputedStyle(element).backgroundColor),
      )
      .toBe("rgb(0, 0, 0)");
    await tool(page, "Reading settings");
    await tool(page, "Focus on reading");
    await expect(
      page.getByRole("button", { name: "Show controls", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Next", exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: `.local/quality-${test.info().project.name}-oled-focus.png`,
      animations: "disabled",
      fullPage: true,
    });
    await page.keyboard.press("Escape");
    await tool(page, "Reading settings");
    await expect(theme).toHaveValue("oled");
    await expect
      .poll(
        async () =>
          (await (await context.request.get(`/api/progress/${book.id}`)).json())
            .data?.epubCfi,
      )
      .toMatch(/^epubcfi\(/);
  } finally {
    await deleteFixtureUser(user.id);
  }
});

test("PDF zoom, fit, selectable text and page persistence work without EPUB font sliders", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  const user = await createFixtureUser(context.request);
  const book = await sourceBook("21076");
  try {
    await page.goto(`/en/read/${book.id}`);
    const canvas = page.locator("canvas.reader-pdf");
    await expect(canvas).toBeVisible({ timeout: 40000 });
    const fitted = (await canvas.boundingBox())!.width;
    await tool(page, "Reading settings");
    await expect(
      page.getByRole("slider", { name: "Font size", exact: true }),
    ).toHaveCount(0);
    const zoom = page.getByRole("slider", { name: "Zoom", exact: true });
    await zoom.fill("100");
    await expect(zoom).toHaveValue("100");
    await expect
      .poll(async () => (await canvas.boundingBox())!.width)
      .not.toBe(fitted);
    const actualSize = (await canvas.boundingBox())!.width;
    await zoom.fill("200");
    await expect
      .poll(async () =>
        Math.abs((await canvas.boundingBox())!.width / actualSize - 2),
      )
      .toBeLessThan(0.03);
    await expect(page.locator(".reader-pdf-text span").first()).toBeAttached();
    await page.screenshot({
      path: `.local/quality-${test.info().project.name}-pdf-zoom.png`,
      animations: "disabled",
      fullPage: true,
    });
    const selection = await page
      .locator(".reader-pdf-text")
      .evaluate((element) => {
        const node = element.querySelector("span");
        if (!node) return "";
        const range = document.createRange();
        range.selectNodeContents(node);
        const selected = window.getSelection();
        selected?.removeAllRanges();
        selected?.addRange(range);
        return selected?.toString() ?? "";
      });
    expect(selection.trim().length).toBeGreaterThan(0);
    await page
      .getByRole("button", { name: "Fit to width", exact: true })
      .click();
    await expect
      .poll(async () => Math.abs((await canvas.boundingBox())!.width - fitted))
      .toBeLessThan(3);
    await tool(page, "Reading settings");
    await pageNumber(page, 2);
    await expect
      .poll(
        async () =>
          (await (await context.request.get(`/api/progress/${book.id}`)).json())
            .data?.pdfPage,
      )
      .toBe(2);
    await page.reload();
    await expect(canvas).toBeVisible({ timeout: 40000 });
    await expect(page.getByRole("spinbutton", { name: /^Page\b/ })).toHaveValue(
      "2",
    );
  } finally {
    await deleteFixtureUser(user.id);
  }
});

test("a failed progress save survives a closed context and retries without losing its local position", async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(120000);
  const user = await createFixtureUser(context.request);
  const book = await sourceBook("21076");
  let recovery: Awaited<ReturnType<typeof browser.newContext>> | undefined;
  const prefix = `kitaphana-reading-draft:${user.id}:${book.id}:`;
  try {
    await page.goto(`/en/read/${book.id}`);
    await expect(page.locator("canvas.reader-pdf")).toBeVisible({
      timeout: 40000,
    });
    await expect
      .poll(
        async () =>
          (await (await context.request.get(`/api/progress/${book.id}`)).json())
            .data?.pdfPage,
      )
      .toBe(1);
    await page.route(`**/api/progress/${book.id}`, (route) =>
      route.request().method() === "PUT"
        ? route.abort("internetdisconnected")
        : route.continue(),
    );
    await pageNumber(page, 3);
    await expect
      .poll(() =>
        page.evaluate(
          (prefix) =>
            Object.keys(localStorage).filter((key) => key.startsWith(prefix))
              .length,
          prefix,
        ),
      )
      .toBeGreaterThan(0);
    await expect(
      page.getByRole("button", { name: "Retry", exact: true }),
    ).toBeVisible({ timeout: 10000 });
    expect(
      (await (await context.request.get(`/api/progress/${book.id}`)).json())
        .data.pdfPage,
    ).toBe(1);
    const storageState = await context.storageState();
    await page.close();
    recovery = await browser.newContext({ storageState, baseURL: testBaseURL });
    const reopened = await recovery.newPage();
    await reopened.goto(`/en/read/${book.id}`);
    await expect(reopened.locator("canvas.reader-pdf")).toBeVisible({
      timeout: 40000,
    });
    await expect(
      reopened.getByRole("spinbutton", { name: /^Page\b/ }),
    ).toHaveValue("3");
    await expect
      .poll(
        async () =>
          (
            await (
              await recovery!.request.get(`/api/progress/${book.id}`)
            ).json()
          ).data?.pdfPage,
      )
      .toBe(3);
    await expect
      .poll(() =>
        reopened.evaluate(
          (prefix) =>
            Object.keys(localStorage).filter((key) => key.startsWith(prefix))
              .length,
          prefix,
        ),
      )
      .toBe(0);
  } finally {
    await recovery?.close();
    await deleteFixtureUser(user.id);
  }
});

test("two real reading contexts expose a conflict and require an explicit position choice", async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(120000);
  const user = await createFixtureUser(context.request);
  const book = await sourceBook("21076");
  let device: Awaited<ReturnType<typeof browser.newContext>> | undefined;
  try {
    await page.goto(`/en/read/${book.id}`);
    await expect(page.locator("canvas.reader-pdf")).toBeVisible({
      timeout: 40000,
    });
    await expect
      .poll(
        async () =>
          (await (await context.request.get(`/api/progress/${book.id}`)).json())
            .data?.pdfPage,
      )
      .toBe(1);
    device = await browser.newContext({
      storageState: await context.storageState(),
      baseURL: testBaseURL,
    });
    const second = await device.newPage();
    await second.goto(`/en/read/${book.id}`);
    await expect(second.locator("canvas.reader-pdf")).toBeVisible({
      timeout: 40000,
    });
    await pageNumber(page, 2);
    await expect
      .poll(
        async () =>
          (await (await context.request.get(`/api/progress/${book.id}`)).json())
            .data?.pdfPage,
      )
      .toBe(2);
    await pageNumber(second, 3);
    await expect(
      second.getByRole("button", {
        name: "Open saved position and discard local draft",
        exact: true,
      }),
    ).toBeVisible();
    expect(
      (await (await context.request.get(`/api/progress/${book.id}`)).json())
        .data.pdfPage,
    ).toBe(2);
    await second
      .getByRole("button", {
        name: "Open saved position and discard local draft",
        exact: true,
      })
      .click();
    await expect(
      second.getByRole("spinbutton", { name: /^Page\b/ }),
    ).toHaveValue("2");
    await pageNumber(page, 4);
    await expect
      .poll(
        async () =>
          (await (await context.request.get(`/api/progress/${book.id}`)).json())
            .data?.pdfPage,
      )
      .toBe(4);
    await pageNumber(second, 5);
    await expect(
      second.getByRole("button", {
        name: "Save this device's position",
        exact: true,
      }),
    ).toBeVisible();
    await second
      .getByRole("button", { name: "Save this device's position", exact: true })
      .click();
    await expect
      .poll(
        async () =>
          (await (await context.request.get(`/api/progress/${book.id}`)).json())
            .data?.pdfPage,
      )
      .toBe(5);
  } finally {
    await device?.close();
    await deleteFixtureUser(user.id);
  }
});

test("changing accounts keeps the previous account's unsaved journal private and intact", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  const a = await createFixtureUser(context.request);
  const book = await sourceBook("21076");
  let b: Awaited<ReturnType<typeof createFixtureUser>> | undefined;
  const prefix = `kitaphana-reading-draft:${a.id}:${book.id}:`;
  try {
    await page.goto(`/en/read/${book.id}`);
    await expect(page.locator("canvas.reader-pdf")).toBeVisible({
      timeout: 40000,
    });
    await expect
      .poll(
        async () =>
          (await (await context.request.get(`/api/progress/${book.id}`)).json())
            .data?.pdfPage,
      )
      .toBe(1);
    await page.route(`**/api/progress/${book.id}`, (route) =>
      route.request().method() === "PUT"
        ? route.abort("internetdisconnected")
        : route.continue(),
    );
    await pageNumber(page, 3);
    await expect
      .poll(() =>
        page.evaluate(
          (prefix) =>
            Object.keys(localStorage).filter((key) => key.startsWith(prefix))
              .length,
          prefix,
        ),
      )
      .toBeGreaterThan(0);
    b = await createFixtureUser(context.request);
    await page.unroute(`**/api/progress/${book.id}`);
    await page.reload();
    await expect(page.locator("canvas.reader-pdf")).toBeVisible({
      timeout: 40000,
    });
    await expect(page.getByRole("spinbutton", { name: /^Page\b/ })).toHaveValue(
      "1",
    );
    await expect
      .poll(
        async () =>
          (await (await context.request.get(`/api/progress/${book.id}`)).json())
            .data?.pdfPage,
      )
      .toBe(1);
    const prior = await page.evaluate(
      (prefix) =>
        Object.keys(localStorage)
          .filter((key) => key.startsWith(prefix))
          .map((key) => JSON.parse(localStorage.getItem(key)!)),
      prefix,
    );
    expect(prior.length).toBeGreaterThan(0);
    expect(prior.some((draft) => draft.position.pdfPage === 3)).toBe(true);
    expect(
      (
        await qaDatabase.readingProgress.findUniqueOrThrow({
          where: { userId_bookId: { userId: a.id, bookId: book.id } },
        })
      ).pdfPage,
    ).toBe(1);
  } finally {
    await deleteFixtureUser(a.id);
    if (b) await deleteFixtureUser(b.id);
  }
});

test("a genuine short Kazakh work can be read from its beginning through its final source line", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  const record = (await kazakhManifest()).records.find(
    (record) => Number(record.rawMetadata?.sourceLineCount) <= 12,
  )!;
  expect(record).toBeTruthy();
  const source = await qaDatabase.bookSource.findUniqueOrThrow({
    where: {
      provider_externalId: {
        provider: "KAZAKH_VERIFIED",
        externalId: record.externalId,
      },
    },
    include: { book: true },
  });
  const user = await createFixtureUser(context.request);
  try {
    await page.goto(`/en/read/${source.bookId}`);
    await expect(
      page.frameLocator(".reader-viewport iframe").first().locator("body"),
    ).toBeVisible({ timeout: 40000 });
    await tool(page, "Contents");
    await page
      .locator(".reader-toc")
      .getByRole("button", { name: record.title, exact: true })
      .click();
    await tool(page, "Contents");
    const first = String(record.rawMetadata?.sourceFirstLine);
    const last = String(record.rawMetadata?.sourceLastLine);
    const stanza = page
      .frameLocator(".reader-viewport iframe")
      .first()
      .locator("#work-source");
    await expect(stanza).toContainText(first);
    await expect(stanza).toContainText(last);
    let reachedStart = false;
    let reachedEnd = false;
    for (let attempt = 0; attempt < 40; attempt++) {
      reachedStart ||= await sourceLineVisible(page, first);
      reachedEnd = reachedStart && (await sourceLineVisible(page, last));
      if (reachedEnd) break;
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await expect(
        page.locator(".reader-viewport iframe").first(),
      ).toBeVisible();
    }
    expect(
      reachedStart,
      "the original first line must be visibly read before the end",
    ).toBe(true);
    expect(
      reachedEnd,
      "the original final stanza must reach the visible reading viewport",
    ).toBe(true);
    await tool(page, "Bookmarks");
    await page
      .getByRole("button", { name: "Add bookmark", exact: true })
      .click();
    await expect
      .poll(
        async () =>
          (
            await (
              await context.request.get(`/api/bookmarks/${source.bookId}`)
            ).json()
          ).data.length,
      )
      .toBeGreaterThan(0);
  } finally {
    await deleteFixtureUser(user.id);
  }
});
