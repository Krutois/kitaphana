import { expect, test, type Page } from "@playwright/test";
import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import {
  createFixtureUser,
  deleteFixtureUser,
  qaDatabase,
  readerAction,
} from "./fixtures";
import type { PoetryCollectionMetadata } from "../../src/lib/imports/poetry";

test.afterAll(async () => qaDatabase.$disconnect());

async function abaiCollection() {
  const rows = await qaDatabase.bookSource.findMany({
    where: { rawMetadata: { path: ["workType"], equals: "poetry_collection" } },
    include: {
      book: {
        include: {
          authors: { include: { author: true } },
          files: { include: { rights: true }, orderBy: { uploadedAt: "desc" } },
        },
      },
    },
  });
  const source = rows.find(
    (row) =>
      (
        (row.rawMetadata as Prisma.JsonObject)
          ?.poetryCollection as Prisma.JsonObject
      )?.authorName === "Абай Құнанбайұлы",
  );
  expect(
    source,
    "Consolidate the authentic Abai selection before running this suite",
  ).toBeTruthy();
  return {
    source: source!,
    poetry: (source!.rawMetadata as Prisma.JsonObject)
      .poetryCollection as unknown as PoetryCollectionMetadata,
  };
}

async function position(page: Page, bookId: string) {
  const response = await page.request.get(`/api/progress/${bookId}`);
  expect(response.ok()).toBe(true);
  return (await response.json()).data as {
    epubCfi: string | null;
    bookFileId: string;
    progressPercent: number;
  } | null;
}

async function bookmarkAndSettle(page: Page, bookId: string) {
  await readerAction(page, "Bookmarks");
  await page.getByRole("button", { name: "Add bookmark", exact: true }).click();
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`/api/bookmarks/${bookId}`)).json()).data
          .length,
    )
    .toBe(1);
  const mark = (
    await (await page.request.get(`/api/bookmarks/${bookId}`)).json()
  ).data[0] as { epubCfi: string };
  await readerAction(page, "Bookmarks");
  await expect
    .poll(async () => (await position(page, bookId))?.epubCfi)
    .toBe(mark.epubCfi);
  return (await position(page, bookId))!;
}

async function lineVisible(page: Page, line: string) {
  return page.evaluate((line) => {
    const clip = document
      .querySelector(".reader-viewport")
      ?.getBoundingClientRect();
    if (!clip) return false;
    for (const frame of document.querySelectorAll<HTMLIFrameElement>(
      ".reader-viewport iframe",
    )) {
      const doc = frame.contentDocument,
        work = doc?.querySelector("#work-source");
      if (!doc || !work) continue;
      const frameRect = frame.getBoundingClientRect();
      const iterator = doc.createTreeWalker(work, NodeFilter.SHOW_TEXT);
      for (let node = iterator.nextNode(); node; node = iterator.nextNode()) {
        const start = node.textContent?.indexOf(line) ?? -1;
        if (start < 0) continue;
        const range = doc.createRange();
        range.setStart(node, start);
        range.setEnd(node, start + line.length);
        if (
          [...range.getClientRects()].some(
            (part) =>
              part.width > 0 &&
              part.height > 0 &&
              part.right + frameRect.left > Math.max(clip.left, 0) &&
              part.left + frameRect.left < Math.min(clip.right, innerWidth) &&
              part.bottom + frameRect.top > clip.top &&
              part.top + frameRect.top < clip.bottom,
          )
        )
          return true;
      }
    }
    return false;
  }, line);
}

async function reachLine(page: Page, line: string) {
  for (let turn = 0; turn < 40; turn++) {
    if (await lineVisible(page, line)) return;
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.waitForTimeout(150);
  }
  expect(
    await lineVisible(page, line),
    `The original verse must actually enter the visible page: ${line}`,
  ).toBe(true);
}

async function openPoem(page: Page, title: string) {
  await expect(page.getByText("Loading book…", { exact: true })).toHaveCount(
    0,
    {
      timeout: 45000,
    },
  );
  await expect(
    page.getByRole("button", { name: "Next", exact: true }),
  ).toBeEnabled();
  await readerAction(page, "Contents");
  await page
    .locator(".reader-toc")
    .getByRole("button", { name: title, exact: true })
    .click();
  await expect(page.locator(".reader-toc")).toHaveCount(0);
  await expect(
    page
      .frameLocator(".reader-viewport iframe")
      .first()
      .getByRole("heading", { name: title, exact: true }),
  ).toBeVisible({ timeout: 30000 });
}

test("an exact edition cover is optimized and a real image failure becomes a labelled typographic cover", async ({
  page,
  context,
}, info) => {
  test.setTimeout(90000);
  const sources = await qaDatabase.bookSource.findMany({
    where: {
      rawMetadata: {
        path: ["coverVerification", "status"],
        equals: "VERIFIED_EDITION_COVER",
      },
    },
    include: { book: { include: { files: true } } },
    take: 3,
  });
  expect(
    sources.length,
    "Real verified covers must be imported before QA",
  ).toBeGreaterThan(0);
  const source = sources[0];
  const cover = (source.rawMetadata as Prisma.JsonObject)
    .coverVerification as Prisma.JsonObject;
  expect(
    source.book.files.some((file) => file.checksum === cover.sourceEpubSha256),
  ).toBe(true);
  const localBytes = await readFile(`public${source.book.coverUrl}`);
  expect(createHash("sha256").update(localBytes).digest("hex")).toBe(
    cover.imageSha256,
  );
  const imageResponse = await context.request.get(source.book.coverUrl!);
  expect(imageResponse.status()).toBe(200);
  expect(
    createHash("sha256")
      .update(await imageResponse.body())
      .digest("hex"),
  ).toBe(cover.imageSha256);
  await page.goto(`/en/books/${source.book.slug}`);
  const art = page.locator(".detail-cover .book-cover:visible");
  await expect(art).toHaveCount(1);
  await expect(art).toHaveAttribute("data-cover-kind", "image");
  const image = art.locator("img");
  await expect(image).toHaveAttribute("src", /\/_next\/image\?/);
  await expect
    .poll(() =>
      image.evaluate(
        (element: HTMLImageElement) =>
          element.complete && element.naturalWidth > 0,
      ),
    )
    .toBe(true);
  const optimizedCover = await context.request.get(
    (await image.getAttribute("src"))!,
  );
  expect(optimizedCover.status()).toBe(200);
  expect(optimizedCover.headers()["content-type"]).toMatch(/^image\//);
  const geometry = await art.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const img = element.querySelector("img")!;
    return {
      ratio: rect.width / rect.height,
      fit: getComputedStyle(img).objectFit,
    };
  });
  expect(Math.abs(geometry.ratio - 2 / 3)).toBeLessThan(0.03);
  expect(geometry.fit).toBe("contain");
  expect(await image.getAttribute("srcset")).toBeTruthy();
  await page.screenshot({
    path: `.local/books-authors-${info.project.name}-cover.png`,
    fullPage: true,
    animations: "disabled",
  });
  await page.route("**/_next/image**", (route) => route.abort("failed"));
  await page.reload();
  await expect(art).toHaveAttribute("data-cover-kind", "typographic");
  await expect(
    art.getByRole("img", { name: new RegExp(`^Typographic cover:`) }),
  ).toBeVisible();
  await expect(art).toContainText(source.book.title);
  await expect(art.locator("img")).toHaveCount(0);
});

test("author pages list their genuine related works and preserve the stored identity", async ({
  page,
}, info) => {
  const { source } = await abaiCollection();
  const author = source.book.authors[0].author;
  await page.goto(`/en/authors/${author.slug}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(author.name);
  await expect(
    page.locator(`.book-card a[href="/en/books/${source.book.slug}"]`).first(),
  ).toBeVisible();
  const displayed = await page
    .locator('.book-card a[href*="/books/"]')
    .evaluateAll((links) => [
      ...new Set(links.map((link) => link.getAttribute("href")!)),
    ]);
  expect(displayed.length).toBeGreaterThan(0);
  for (const href of displayed) {
    const slug = decodeURIComponent(href.split("/books/")[1]);
    const book = await qaDatabase.book.findUniqueOrThrow({
      where: { slug },
      include: { authors: true, sources: true },
    });
    expect(book.authors.some((link) => link.authorId === author.id)).toBe(true);
    expect(
      book.sources.some(
        (row) => (row.rawMetadata as Prisma.JsonObject)?.workType === "poem",
      ),
    ).toBe(false);
  }
  if (author.biography.trim())
    await expect(page.locator(".author-detail")).toContainText(
      author.biography,
    );
  await expect(page.locator(".author-detail")).not.toContainText(
    /Lorem ipsum|Biography coming soon/i,
  );
  await page.screenshot({
    path: `.local/books-authors-${info.project.name}-author.png`,
    fullPage: true,
    animations: "disabled",
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
});

test("poetry reader preserves real stanzas, every title, navigation, bookmarks and reload position", async ({
  page,
  context,
}, info) => {
  test.setTimeout(180000);
  const user = await createFixtureUser(context.request);
  try {
    const { source, poetry } = await abaiCollection();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const file = source.book.files.find(
      (candidate) =>
        candidate.format === "EPUB" &&
        candidate.rights?.status === "AUTHORIZED",
    )!;
    await page.goto(`/en/read/${source.bookId}`);
    const format = page.getByRole("combobox", { name: "Format", exact: true });
    if (await format.count()) await format.selectOption(file.id);
    await expect(
      page.getByRole("button", { name: "Next", exact: true }),
    ).toBeVisible({ timeout: 45000 });
    await readerAction(page, "Contents");
    await expect
      .poll(() => page.locator(".reader-toc li button").count())
      .toBeGreaterThanOrEqual(poetry.verifiedPoemCount);
    const titles = await page
      .locator(".reader-toc li button")
      .allTextContents();
    expect(
      titles.slice(0, poetry.verifiedPoemCount).map((title) => title.trim()),
    ).toEqual(poetry.poems.map((poem) => poem.title));
    await readerAction(page, "Contents");
    const selected = [
      poetry.poems[0],
      poetry.poems[Math.floor(poetry.poems.length / 2)],
      poetry.poems.at(-1)!,
    ];
    for (const poem of selected) {
      await openPoem(page, poem.title);
      const firstLine = poem.originalText
        .split(/\r?\n/)
        .find((line) => line.trim())!;
      await reachLine(page, firstLine);
      const work = page
        .frameLocator(".reader-viewport iframe")
        .first()
        .locator("#work-source");
      const actual = (await work.locator("p.stanza").allInnerTexts())
        .join("\n\n")
        .replace(/\r\n/g, "\n");
      expect(actual).toBe(poem.originalText.replace(/\r\n/g, "\n"));
      const style = await work
        .locator("p.stanza")
        .first()
        .evaluate((element) => ({
          align: getComputedStyle(element).textAlign,
          indent: getComputedStyle(element).textIndent,
        }));
      expect(style.align).not.toBe("justify");
      expect(style.indent).toBe("0px");
    }
    const finalPoem = selected.at(-1)!;
    const lastLine = finalPoem.originalText
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .at(-1)!;
    await reachLine(page, lastLine);
    await expect
      .poll(async () => (await position(page, source.bookId))?.epubCfi)
      .toMatch(/^epubcfi\(/);
    await readerAction(page, "Bookmarks");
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
      .toBe(1);
    const mark = (
      await (
        await context.request.get(`/api/bookmarks/${source.bookId}`)
      ).json()
    ).data[0] as { epubCfi: string };
    await readerAction(page, "Bookmarks");
    await expect
      .poll(async () => (await position(page, source.bookId))?.epubCfi)
      .toBe(mark.epubCfi);
    const saved = (await position(page, source.bookId))!;
    await page.goto("/en/library");
    await page.goto(`/en/read/${source.bookId}`);
    await expect
      .poll(async () => (await position(page, source.bookId))?.epubCfi)
      .toBe(saved.epubCfi);
    await expect(
      page
        .frameLocator(".reader-viewport iframe")
        .first()
        .getByRole("heading", { name: finalPoem.title, exact: true }),
    ).toBeVisible({ timeout: 45000 });
    await openPoem(page, poetry.poems[0].title);
    await expect
      .poll(async () => (await position(page, source.bookId))?.epubCfi)
      .not.toBe(mark.epubCfi);
    await readerAction(page, "Bookmarks");
    await page.locator(".reader-panel li").getByRole("button").first().click();
    await expect
      .poll(async () => (await position(page, source.bookId))?.epubCfi)
      .toBe(mark.epubCfi);
    await expect(
      page
        .frameLocator(".reader-viewport iframe")
        .first()
        .getByRole("heading", { name: finalPoem.title, exact: true }),
    ).toBeVisible();
    expect(errors).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `.local/books-authors-${info.project.name}-poetry.png`,
      fullPage: true,
      animations: "disabled",
    });
    await writeFile(
      `.local/poetry-reader-proof-${info.project.name}.json`,
      JSON.stringify(
        {
          verifiedAt: new Date().toISOString(),
          result: "PASS",
          browser: info.project.name,
          bookId: source.bookId,
          bookFileId: file.id,
          fileSha256: file.checksum,
          verifiedPoemCount: poetry.verifiedPoemCount,
          allOriginalTitles: true,
          selectedOriginalPoems: selected.map((poem) => poem.title),
          beginningVisible: true,
          literaryEndingVisible: true,
          bookmarksAndReload: true,
          errors,
        },
        null,
        2,
      ),
    );
  } finally {
    await deleteFixtureUser(user.id);
  }
});

test("one poetry collection card replaces individual poems and their old URLs lead to the original section", async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  const { source, poetry } = await abaiCollection();
  const response = await context.request.get(
    "/api/books?shelf=poetry&language=kk&pageSize=48",
  );
  expect(response.status()).toBe(200);
  const result = (await response.json()).data as {
    id: string;
    slug: string;
    poetryCollection?: { verifiedPoemCount: number };
  }[];
  expect(result.filter((book) => book.id === source.bookId)).toHaveLength(1);
  for (const poem of poetry.poems)
    expect(result.map((book) => book.id)).not.toContain(poem.legacyBookId);
  await page.goto("/en/catalog?shelf=poetry&language=kk");
  expect(
    await page
      .locator(`.book-card a[href="/en/books/${source.book.slug}"]`)
      .count(),
  ).toBeGreaterThan(0);
  expect(await page.locator(".book-card").count()).toBe(result.length);
  const poem = poetry.poems.find((candidate) => candidate.title === "Күз")!;
  await page.goto(`/en/catalog?q=${encodeURIComponent(poem.title)}`);
  await expect(
    page.locator(`.book-card a[href="/en/books/${source.book.slug}"]`).first(),
  ).toBeVisible();
  const search = (
    await (
      await context.request.get(
        `/api/books?shelf=reading&q=${encodeURIComponent(poem.title)}`,
      )
    ).json()
  ).data as { id: string }[];
  expect(search.map((book) => book.id)).toContain(source.bookId);
  expect(search.map((book) => book.id)).not.toContain(poem.legacyBookId);
  await page.goto(`/en/books/${poem.legacySlug}`);
  await expect(page).toHaveURL(
    new RegExp(`/en/books/${source.book.slug}(?:[?#]|$)`),
  );
  const poemSection = page.locator(`#poem-${poem.position}:visible`);
  await expect(poemSection).toHaveCount(1);
  await expect(poemSection).toContainText(poem.title);
  const read = poemSection.locator('a[href*="/read/"]');
  const destination = new URL(
    (await read.getAttribute("href"))!,
    "http://127.0.0.1:3000",
  );
  expect(destination.pathname).toBe(`/en/read/${source.bookId}`);
  expect(destination.searchParams.get("section")).toBe(poem.href);
});

test("a legacy poem reader retains its actual CFI and a section deep link opens the intended collection poem", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  const user = await createFixtureUser(context.request);
  try {
    const { source, poetry } = await abaiCollection();
    const poem = poetry.poems.find((candidate) => candidate.title === "Күз")!;
    await page.goto(`/en/read/${poem.legacyBookId}`);
    await expect(
      page.getByRole("button", { name: "Next", exact: true }),
    ).toBeVisible({ timeout: 45000 });
    await openPoem(page, poem.title);
    await reachLine(
      page,
      poem.originalText.split(/\r?\n/).find((line) => line.trim())!,
    );
    await expect
      .poll(async () => (await position(page, poem.legacyBookId!))?.epubCfi)
      .toMatch(/^epubcfi\(/);
    const legacySaved = await bookmarkAndSettle(page, poem.legacyBookId!);
    await page.reload();
    await expect
      .poll(async () => (await position(page, poem.legacyBookId!))?.epubCfi)
      .toBe(legacySaved.epubCfi);
    await expect(
      page
        .frameLocator(".reader-viewport iframe")
        .first()
        .getByRole("heading", { name: poem.title, exact: true }),
    ).toBeVisible({ timeout: 45000 });
    await page.goto(
      `/en/read/${source.bookId}?section=${encodeURIComponent(poem.href)}`,
    );
    await expect(
      page
        .frameLocator(".reader-viewport iframe")
        .first()
        .getByRole("heading", { name: poem.title, exact: true }),
    ).toBeVisible({ timeout: 45000 });
    await expect
      .poll(() => new URL(page.url()).searchParams.has("section"))
      .toBe(false);
    await expect
      .poll(async () => (await position(page, source.bookId))?.epubCfi)
      .toMatch(/^epubcfi\(/);
    const collectionSaved = await bookmarkAndSettle(page, source.bookId);
    await page.reload();
    await expect(
      page
        .frameLocator(".reader-viewport iframe")
        .first()
        .getByRole("heading", { name: poem.title, exact: true }),
    ).toBeVisible({ timeout: 45000 });
    await expect
      .poll(async () => (await position(page, source.bookId))?.epubCfi)
      .toBe(collectionSaved.epubCfi);
    // A saved position already exists. Explicitly open a different poem and
    // bookmark immediately, without a page turn to trigger an incidental save.
    const nextPoem = poetry.poems.find(
      (candidate) => candidate.href !== poem.href,
    )!;
    await page.goto(
      `/en/read/${source.bookId}?section=${encodeURIComponent(nextPoem.href)}`,
    );
    await expect(
      page
        .frameLocator(".reader-viewport iframe")
        .first()
        .getByRole("heading", { name: nextPoem.title, exact: true }),
    ).toBeVisible({ timeout: 45000 });
    await expect
      .poll(() => new URL(page.url()).searchParams.has("section"))
      .toBe(false);
    await expect
      .poll(async () => {
        const current = await position(page, source.bookId);
        return Boolean(
          current?.epubCfi && current.epubCfi !== collectionSaved.epubCfi,
        );
      })
      .toBe(true);
    const sectionSaved = (await position(page, source.bookId))!;
    expect(sectionSaved.epubCfi).toMatch(/^epubcfi\(/);
    await readerAction(page, "Bookmarks");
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
      .toBe(2);
    const latestMark = (
      await (
        await context.request.get(`/api/bookmarks/${source.bookId}`)
      ).json()
    ).data[0] as { epubCfi: string };
    expect(latestMark.epubCfi).toBe(sectionSaved.epubCfi);
    await page.reload();
    await expect(
      page
        .frameLocator(".reader-viewport iframe")
        .first()
        .getByRole("heading", { name: nextPoem.title, exact: true }),
    ).toBeVisible({ timeout: 45000 });
    await expect
      .poll(async () => (await position(page, source.bookId))?.epubCfi)
      .toBe(sectionSaved.epubCfi);
    expect((await position(page, poem.legacyBookId!))?.epubCfi).toBe(
      legacySaved.epubCfi,
    );
  } finally {
    await deleteFixtureUser(user.id);
  }
});

test("visual matrix captures ready library pages at 320, 390 and 1440 pixels", async ({
  page,
  context,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "The matrix explicitly covers all three viewport widths.",
  );
  test.setTimeout(180000);
  const user = await createFixtureUser(context.request);
  const { source, poetry } = await abaiCollection();
  const covered = await qaDatabase.bookSource.findFirstOrThrow({
    where: {
      rawMetadata: {
        path: ["coverVerification", "status"],
        equals: "VERIFIED_EDITION_COVER",
      },
    },
    include: { book: { include: { authors: { include: { author: true } } } } },
  });
  const author = covered.book.authors[0].author;
  const errors: string[] = [];
  const checkedImages = new Set<string>();
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: width < 768 ? 844 : 1000 });
      for (const [name, pathname] of [
        ["home", "/kk"],
        ["catalog", "/kk/catalog"],
        ["collection", `/kk/books/${source.book.slug}`],
        ["cover", `/kk/books/${covered.book.slug}`],
        ["author", `/kk/authors/${author.slug}`],
        ["poetry", `/en/read/${source.bookId}`],
      ]) {
        const response = await page.goto(pathname);
        expect(response?.status(), pathname).toBe(200);
        await expect(page.getByRole("main")).toBeVisible();
        if (name === "poetry") {
          await expect(
            page.getByText("Loading book…", { exact: true }),
          ).toHaveCount(0, { timeout: 45000 });
          await expect(
            page.getByRole("button", { name: "Next", exact: true }),
          ).toBeEnabled();
          await expect(
            page
              .frameLocator(".reader-viewport iframe")
              .first()
              .locator("#work-source"),
          ).toContainText(/[әғқңөұүһіӘҒҚҢӨҰҮҺІ]/);
        } else {
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          if (name === "collection") {
            const contents = page.locator("#poetry-contents:visible");
            await expect(contents).toHaveCount(1);
            await expect(contents).toBeVisible();
          }
          if (name === "cover")
            await expect
              .poll(() =>
                page
                  .locator(".detail-cover img:visible")
                  .evaluate(
                    (element: HTMLImageElement) =>
                      element.complete && element.naturalWidth > 0,
                  ),
              )
              .toBe(true);
        }
        await page.evaluate(() => document.fonts.ready.then(() => true));
        for (const image of await page.locator("img:visible").all()) {
          await image.scrollIntoViewIfNeeded();
          await expect
            .poll(() =>
              image.evaluate(
                (element: HTMLImageElement) =>
                  element.complete && element.naturalWidth > 0,
              ),
            )
            .toBe(true);
          const imageSrc = (await image.getAttribute("src"))!;
          if (
            imageSrc.startsWith("/_next/image?") &&
            !checkedImages.has(imageSrc)
          ) {
            const optimized = await context.request.get(imageSrc);
            expect(optimized.status(), imageSrc).toBe(200);
            expect(optimized.headers()["content-type"], imageSrc).toMatch(
              /^image\//,
            );
            checkedImages.add(imageSrc);
          }
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          `${width}px ${name}`,
        ).toBeLessThanOrEqual(width + 1);
        await page.screenshot({
          path: `.local/books-authors-${width}-${name}.png`,
          fullPage: true,
          animations: "disabled",
        });
      }
    }
    expect(poetry.verifiedPoemCount).toBe(23);
    expect(errors).toEqual([]);
  } finally {
    await deleteFixtureUser(user.id);
  }
});
