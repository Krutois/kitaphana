import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import {
  createFixtureUser,
  deleteFixtureUser,
  qaDatabase,
  readerAction,
} from "./fixtures";

type Chapter = { title: string; href: string; navOccurrence?: number };
type Validation = {
  status: string;
  complete: boolean;
  workType: string;
  firstChapter?: Chapter;
  anotherChapter?: Chapter;
  lastLiteraryChapter?: Chapter;
  firstTextAnchor?: string;
  anotherTextAnchor?: string;
  endingTextAnchor?: string;
  chapters?: (Chapter & { firstText?: string })[];
  pageCount?: number;
  firstContentPage?: number;
  anotherContentPage?: number;
  lastContentPage?: number;
  firstPageTextAnchor?: string;
  lastPageTextAnchor?: string;
};
type SourceRecord = {
  provider: "GUTENBERG" | "KAZAKH_VERIFIED" | "OPEN_LICENSED";
  externalId: string;
  title: string;
  languageCode: string;
  rights: { status: string };
  files: { format: "EPUB" | "PDF"; sha256: string }[];
  rawMetadata: { fullBookValidation?: Validation };
};

const manifestPaths = (process.env.FULL_BOOKS_MANIFEST ?? "")
  .split(";")
  .filter(Boolean);
const records = manifestPaths.flatMap((filename) => {
  const manifest = JSON.parse(readFileSync(filename, "utf8")) as {
    provider?: SourceRecord["provider"];
    records: SourceRecord[];
  };
  return manifest.records.map((record) => ({
    ...record,
    provider: record.provider ?? manifest.provider!,
  }));
});
const uniqueRecords = [
  ...new Map(
    records.map((record) => [
      `${record.provider}:${record.externalId}`,
      record,
    ]),
  ).values(),
];

test.afterAll(async () => qaDatabase.$disconnect());

if (!uniqueRecords.length)
  test("full-book verification requires an explicitly pinned manifest", () => {
    test.skip(true, "Set FULL_BOOKS_MANIFEST to reviewed source manifests.");
  });

async function imported(record: SourceRecord) {
  expect(record.rights.status).toBe("AUTHORIZED");
  expect(record.rawMetadata.fullBookValidation?.complete).toBe(true);
  expect(record.rawMetadata.fullBookValidation?.workType).not.toMatch(
    /poem|excerpt|preview/i,
  );
  return qaDatabase.bookSource.findUniqueOrThrow({
    where: {
      provider_externalId: {
        provider: record.provider,
        externalId: record.externalId,
      },
    },
    include: {
      book: {
        include: { files: { include: { rights: true } } },
      },
    },
  });
}

/** Check the exact source anchor's range intersects the visible EPUB page. */
async function anchorVisible(page: Page, anchor: string) {
  return page.evaluate((expected) => {
    const viewport = document
      .querySelector(".reader-viewport")
      ?.getBoundingClientRect();
    if (!viewport) return false;
    for (const frame of document.querySelectorAll<HTMLIFrameElement>(
      ".reader-viewport iframe",
    )) {
      const doc = frame.contentDocument;
      if (!doc?.body) continue;
      const rect = frame.getBoundingClientRect();
      const iterator = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
      // Keep one span per text node; whole novel parts can contain 500k chars.
      const chunks: string[] = [];
      const spans: {
        node: Node;
        start: number;
        end: number;
        rawStart: number;
      }[] = [];
      let length = 0;
      let trailingSpace = false;
      for (let node = iterator.nextNode(); node; node = iterator.nextNode()) {
        if (node.parentElement?.closest("script,style")) continue;
        const value = node.textContent ?? "";
        let normalized = value.replace(/\s+/gu, " ");
        let rawStart = 0;
        if (trailingSpace && normalized.startsWith(" ")) {
          normalized = normalized.slice(1);
          rawStart = /^\s+/u.exec(value)?.[0].length ?? 0;
        }
        if (!normalized) continue;
        chunks.push(normalized);
        spans.push({
          node,
          start: length,
          end: length + normalized.length,
          rawStart,
        });
        length += normalized.length;
        trailingSpace = normalized.endsWith(" ");
      }
      const text = chunks.join("");
      const wanted = expected.replace(/\s+/gu, " ").trim();
      const start = text.indexOf(wanted);
      if (start < 0) continue;
      const first = spans.find(
        (span) => span.start <= start && start < span.end,
      )!;
      const lastIndex = start + wanted.length - 1;
      const last = spans.find(
        (span) => span.start <= lastIndex && lastIndex < span.end,
      )!;
      const rawOffset = (span: typeof first, index: number) => {
        const value = (span.node.textContent ?? "").slice(span.rawStart);
        let normalizedIndex = span.start;
        // DOM Range offsets and string lengths both use UTF-16 code units.
        for (const token of value.matchAll(/\s+|[^\s]/g)) {
          if (normalizedIndex++ === index) return span.rawStart + token.index!;
        }
        throw new Error("Source anchor offset is outside its text node");
      };
      const range = doc.createRange();
      range.setStart(first.node, rawOffset(first, start));
      range.setEnd(last.node, rawOffset(last, lastIndex) + 1);
      if (
        [...range.getClientRects()].some(
          (part) =>
            part.width > 0 &&
            part.height > 0 &&
            part.right + rect.left > Math.max(0, viewport.left) &&
            part.left + rect.left < Math.min(innerWidth, viewport.right) &&
            part.bottom + rect.top > Math.max(0, viewport.top) &&
            part.top + rect.top < Math.min(innerHeight, viewport.bottom),
        )
      )
        return true;
    }
    return false;
  }, anchor);
}

async function currentText(page: Page) {
  return page.locator(".reader-viewport iframe").evaluateAll((frames) =>
    frames
      .map(
        (frame) =>
          (frame as HTMLIFrameElement).contentDocument?.body?.textContent ?? "",
      )
      .join(" ")
      .replace(/\s+/gu, " ")
      .trim(),
  );
}

async function openChapter(page: Page, chapter: Chapter) {
  await readerAction(page, "Contents");
  await page
    .locator(".reader-toc")
    .getByRole("button", { name: chapter.title.trim(), exact: true })
    .nth(chapter.navOccurrence ?? 0)
    .click();
  await expect(page.locator(".reader-toc")).toHaveCount(0);
  await expect
    .poll(async () => (await currentText(page)).length, { timeout: 30000 })
    .toBeGreaterThan(100);
}

async function reachAnchor(page: Page, anchor: string, maximumTurns: number) {
  for (let turn = 0; turn <= maximumTurns; turn++) {
    if (await anchorVisible(page, anchor)) return turn;
    if (turn === maximumTurns) break;
    await page.getByRole("button", { name: "Next", exact: true }).click();
    // Wait for an actual new visible CFI/column before inspecting the range.
    await page.waitForTimeout(160);
  }
  expect(
    await anchorVisible(page, anchor),
    `The real source anchor must reach a visible EPUB page: ${anchor}`,
  ).toBe(true);
  return maximumTurns;
}

async function progress(page: Page, bookId: string) {
  const response = await page.request.get(`/api/progress/${bookId}`);
  expect(response.ok()).toBe(true);
  return (await response.json()).data as {
    epubCfi: string | null;
    pdfPage: number | null;
    progressPercent: number;
  } | null;
}

async function sourceFile(record: SourceRecord, page: Page) {
  const source = await imported(record);
  const expected =
    record.files.find((file) => file.format === "EPUB") ?? record.files[0];
  expect(
    expected,
    "The reviewed edition must have an original file",
  ).toBeTruthy();
  const file = source.book.files.find(
    (candidate) =>
      candidate.format === expected.format &&
      candidate.checksum === expected.sha256,
  );
  expect(
    file,
    "The imported file must match the reviewed original SHA",
  ).toBeTruthy();
  expect(file!.rightsStatus).toBe("AUTHORIZED");
  expect(file!.rights?.status).toBe("AUTHORIZED");
  const delivery = await page.request.get(`/api/files/${file!.id}`);
  expect(delivery.ok()).toBe(true);
  expect(
    createHash("sha256")
      .update(await delivery.body())
      .digest("hex"),
  ).toBe(expected.sha256);
  return { source, file: file!, expected };
}

async function openOriginal(page: Page, bookId: string, fileId: string) {
  const response = await page.goto(`/en/read/${bookId}`);
  expect(response?.status()).toBe(200);
  const format = page.getByRole("combobox", { name: "Format", exact: true });
  if (await format.count()) await format.selectOption(fileId);
  await expect(page.getByText("Loading book…", { exact: true })).toHaveCount(
    0,
    {
      timeout: 40000,
    },
  );
  await expect(
    page.getByRole("button", { name: "Next", exact: true }),
  ).toBeVisible({ timeout: 40000 });
}

for (const record of uniqueRecords) {
  test(`complete source opens from real beginning to ending: ${record.provider}/${record.externalId} ${record.title}`, async ({
    page,
    context,
  }, info) => {
    test.skip(
      info.project.name !== "desktop",
      "Every file is verified on desktop; selected full workflows also run on mobile.",
    );
    test.setTimeout(180000);
    const user = await createFixtureUser(context.request);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    try {
      const { source, file, expected } = await sourceFile(record, page);
      const validation = record.rawMetadata.fullBookValidation!;
      await openOriginal(page, source.bookId, file.id);
      let evidence: Record<string, unknown>;
      if (file.format === "EPUB") {
        expect(validation.firstChapter).toBeTruthy();
        expect(validation.anotherChapter).toBeTruthy();
        expect(validation.lastLiteraryChapter).toBeTruthy();
        expect(validation.firstTextAnchor?.length).toBeGreaterThan(15);
        expect(validation.endingTextAnchor?.length).toBeGreaterThan(15);
        await openChapter(page, validation.firstChapter!);
        const firstTurns = await reachAnchor(
          page,
          validation.firstTextAnchor!,
          20,
        );
        await expect
          .poll(async () => (await progress(page, source.bookId))?.epubCfi)
          .toMatch(/^epubcfi\(/);
        const firstCfi = (await progress(page, source.bookId))!.epubCfi;
        await openChapter(page, validation.anotherChapter!);
        await expect
          .poll(async () => (await progress(page, source.bookId))?.epubCfi)
          .not.toBe(firstCfi);
        await openChapter(page, validation.lastLiteraryChapter!);
        const lastTurns = await reachAnchor(
          page,
          validation.endingTextAnchor!,
          120,
        );
        evidence = {
          firstChapter: validation.firstChapter,
          firstTextAnchor: validation.firstTextAnchor,
          anotherChapter: validation.anotherChapter,
          lastLiteraryChapter: validation.lastLiteraryChapter,
          endingTextAnchor: validation.endingTextAnchor,
          firstTurns,
          lastTurns,
          beginningVisible: true,
          literaryEndingVisible: true,
        };
      } else {
        const input = page.getByRole("spinbutton", { name: /^Page\b/ });
        const pages = Number(await input.getAttribute("max"));
        expect(pages).toBeGreaterThan(1);
        if (validation.pageCount) expect(pages).toBe(validation.pageCount);
        const pageTexts: { page: number; text: string }[] = [];
        const positions = [
          ...new Set(
            [
              1,
              Math.ceil(pages / 2),
              pages,
              validation.firstContentPage,
              validation.anotherContentPage,
              validation.lastContentPage,
            ].filter(
              (position): position is number => typeof position === "number",
            ),
          ),
        ];
        for (const position of positions) {
          const previousText = (
            await page.locator(".reader-pdf-text").innerText()
          ).trim();
          await input.fill(String(position));
          await input.press("Tab");
          await expect(page.locator("canvas.reader-pdf")).toBeVisible();
          await expect
            .poll(async () => (await progress(page, source.bookId))?.pdfPage)
            .toBe(position);
          await expect
            .poll(async () =>
              (await page.locator(".reader-pdf-text").innerText()).trim(),
            )
            .not.toBe("");
          if (position !== 1)
            await expect
              .poll(async () =>
                (await page.locator(".reader-pdf-text").innerText()).trim(),
              )
              .not.toBe(previousText);
          pageTexts.push({
            page: position,
            text: (await page.locator(".reader-pdf-text").innerText())
              .replace(/\s+/gu, " ")
              .trim(),
          });
        }
        expect(pageTexts[0].text).not.toBe(pageTexts[2].text);
        if (validation.firstPageTextAnchor)
          expect(pageTexts[0].text).toContain(validation.firstPageTextAnchor);
        if (validation.lastPageTextAnchor)
          expect(pageTexts[2].text).toContain(validation.lastPageTextAnchor);
        if (validation.firstContentPage && validation.lastContentPage) {
          const firstContent = pageTexts.find(
            (entry) => entry.page === validation.firstContentPage,
          );
          const middleContent = pageTexts.find(
            (entry) => entry.page === validation.anotherContentPage,
          );
          const lastContent = pageTexts.find(
            (entry) => entry.page === validation.lastContentPage,
          );
          const normalize = (text: string) =>
            text.normalize("NFKC").replace(/\s+/gu, " ").trim();
          expect(normalize(firstContent!.text)).toContain(
            normalize(validation.firstTextAnchor!),
          );
          if (validation.anotherTextAnchor)
            expect(normalize(middleContent!.text)).toContain(
              normalize(validation.anotherTextAnchor),
            );
          expect(normalize(lastContent!.text)).toContain(
            normalize(validation.endingTextAnchor!),
          );
          expect(normalize(lastContent!.text)).toContain("THE END.");
          const ending = page
            .locator(".reader-pdf-text span")
            .filter({ hasText: "THE END." })
            .first();
          // The literary ending precedes the bottom page number/blank margin.
          // Scrolling to scrollHeight can move THE END above the viewport.
          await ending.scrollIntoViewIfNeeded();
          await expect(ending).toBeInViewport();
          await page.screenshot({
            path: `.local/full-books-${info.project.name}-euclid-ending.png`,
            animations: "disabled",
          });
        }
        evidence = {
          pageCount: pages,
          pageTexts,
          meaningfulBeginningVisible: Boolean(validation.firstContentPage),
          meaningfulEndingVisible: Boolean(validation.lastContentPage),
          meaningfulStartPage: validation.firstContentPage,
          meaningfulEndPage: validation.lastContentPage,
        };
      }
      expect(errors).toEqual([]);
      await mkdir(".local/full-books-proof", { recursive: true });
      await writeFile(
        `.local/full-books-proof/${record.provider}-${record.externalId}-${expected.sha256}.json`,
        JSON.stringify(
          {
            provider: record.provider,
            externalId: record.externalId,
            title: record.title,
            bookId: source.bookId,
            bookFileId: file.id,
            fileSha256: expected.sha256,
            format: file.format,
            textLanguage: record.languageCode,
            verifiedAt: new Date().toISOString(),
            browser: info.project.name,
            result: "PASS",
            ...evidence,
          },
          null,
          2,
        ) + "\n",
      );
    } finally {
      await deleteFixtureUser(user.id);
    }
  });
}

const epubRecords = uniqueRecords.filter((record) =>
  record.files.some((file) => file.format === "EPUB"),
);
const workflowRecords = [
  ...epubRecords.filter((record) => record.languageCode === "kk").slice(0, 1),
  ...epubRecords.filter((record) => record.languageCode !== "kk").slice(0, 3),
].slice(0, 3);

for (const record of workflowRecords) {
  test(`full reading settings, bookmark and reopen: ${record.provider}/${record.externalId} ${record.title}`, async ({
    page,
    context,
  }, info) => {
    test.setTimeout(150000);
    const user = await createFixtureUser(context.request);
    try {
      const { source, file } = await sourceFile(record, page);
      const validation = record.rawMetadata.fullBookValidation!;
      await openOriginal(page, source.bookId, file.id);
      await expect
        .poll(async () => (await progress(page, source.bookId))?.epubCfi)
        .toMatch(/^epubcfi\(/);
      const initialCfi = (await progress(page, source.bookId))!.epubCfi;
      await openChapter(page, validation.anotherChapter!);
      const anotherAnchor =
        validation.anotherTextAnchor ??
        validation.chapters?.find(
          (chapter) => chapter.href === validation.anotherChapter?.href,
        )?.firstText;
      expect(
        anotherAnchor?.length,
        "The real selected chapter needs an original text anchor",
      ).toBeGreaterThan(15);
      await reachAnchor(page, anotherAnchor!, 20);
      await expect
        .poll(async () => {
          const current = await progress(page, source.bookId);
          return Boolean(
            current?.epubCfi &&
            /^epubcfi\(/.test(current.epubCfi) &&
            current.epubCfi !== initialCfi,
          );
        })
        .toBe(true);
      const before = (await progress(page, source.bookId))!;
      await readerAction(page, "Reading settings");
      const font = page.getByRole("slider", { name: /^Font size/ });
      const size = Math.min(30, Number(await font.inputValue()) + 2);
      await font.fill(String(size));
      await expect
        .poll(async () =>
          page
            .frameLocator(".reader-viewport iframe")
            .first()
            .locator("body")
            .evaluate((body) => getComputedStyle(body).fontSize),
        )
        .toBe(`${size}px`);
      await page
        .getByRole("combobox")
        .filter({ has: page.locator('option[value="sepia"]') })
        .selectOption("sepia");
      await expect
        .poll(async () =>
          page
            .frameLocator(".reader-viewport iframe")
            .first()
            .locator("body")
            .evaluate((body) => getComputedStyle(body).backgroundColor),
        )
        .toBe("rgb(239, 228, 206)");
      await readerAction(page, "Reading settings");
      await expect
        .poll(async () => {
          const current = await progress(page, source.bookId);
          return Boolean(
            current !== null &&
            current.epubCfi?.split("!")[0] === before.epubCfi?.split("!")[0] &&
            Math.abs(current.progressPercent - before.progressPercent) < 3,
          );
        })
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
      expect(mark.epubCfi).toMatch(/^epubcfi\(/);
      await expect
        .poll(async () => (await progress(page, source.bookId))?.epubCfi)
        .toBe(mark.epubCfi);
      const saved = (await progress(page, source.bookId))!;
      await page.goto("/en/library");
      await openOriginal(page, source.bookId, file.id);
      await expect
        .poll(async () => (await progress(page, source.bookId))?.epubCfi)
        .toBe(saved.epubCfi);
      await readerAction(page, "Reading settings");
      await expect(font).toHaveValue(String(size));
      await expect(
        page
          .getByRole("combobox")
          .filter({ has: page.locator('option[value="sepia"]') }),
      ).toHaveValue("sepia");
      await readerAction(page, "Reading settings");
      await openChapter(page, validation.firstChapter!);
      await expect
        .poll(async () => (await progress(page, source.bookId))?.epubCfi)
        .not.toBe(mark.epubCfi);
      await readerAction(page, "Bookmarks");
      await page
        .locator(".reader-panel li")
        .getByRole("button")
        .first()
        .click();
      await expect
        .poll(async () => (await progress(page, source.bookId))?.epubCfi)
        .toBe(mark.epubCfi);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
      await page.screenshot({
        path: `.local/full-books-${info.project.name}-${record.provider}-${record.externalId}.png`,
        animations: "disabled",
        fullPage: true,
      });
    } finally {
      await deleteFixtureUser(user.id);
    }
  });
}
