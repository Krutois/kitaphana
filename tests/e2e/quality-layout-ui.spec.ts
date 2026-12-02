import { expect, test } from "@playwright/test";
import { createFixtureUser, deleteFixtureUser, qaDatabase } from "./fixtures";

test.afterAll(async () => qaDatabase.$disconnect());

for (const width of [320, 375, 390, 430, 768, 1024, 1440, 1920]) {
  test(`major pages preserve layout and localized rendering at ${width}px`, async ({
    page,
    context,
  }, info) => {
    test.skip(
      info.project.name !== "desktop",
      "This matrix explicitly sets all viewport widths in one browser project.",
    );
    test.setTimeout(180000);
    const user = await createFixtureUser(context.request, "ADMIN");
    const source = await qaDatabase.bookSource.findFirstOrThrow({
      where: {
        provider: "KAZAKH_VERIFIED",
        externalId: { startsWith: "ws-" },
        book: {
          readingAvailability: "AVAILABLE",
          languageCode: "kk",
          visibility: "PUBLISHED",
        },
      },
      select: { book: { select: { id: true, slug: true } } },
    });
    const errors: string[] = [];
    page.on("pageerror", (error) =>
      errors.push(`${page.url()}: ${error.message}`),
    );
    await page.setViewportSize({ width, height: width < 768 ? 844 : 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    try {
      for (const locale of ["kk", "ru", "en"]) {
        for (const path of [
          "",
          "/catalog",
          `/books/${source.book.slug}`,
          "/library",
          "/profile",
          "/admin",
          "/admin/books",
          `/read/${source.book.id}`,
        ]) {
          const response = await page.goto(`/${locale}${path}`);
          expect(response?.status(), `${width} ${locale}${path}`).toBe(200);
          await expect(page.getByRole("main")).toBeVisible();
          await expect(page.locator("html")).toHaveAttribute("lang", locale);
          if (path.startsWith("/read/")) {
            await expect(
              page
                .frameLocator(".reader-viewport iframe")
                .first()
                .locator("#work-source"),
            ).toContainText(/[ӘҒҚҢӨҰҮҺІәғқңөұүһі]/, { timeout: 40000 });
            await expect(
              page.getByText(
                /^(Кітап жүктелуде…|Загрузка книги…|Loading book…)$/,
              ),
            ).toHaveCount(0);
          }
          const overflow = await page.evaluate(() => ({
            width: innerWidth,
            scroll: document.documentElement.scrollWidth,
            offending: [...document.querySelectorAll<HTMLElement>("main *")]
              .filter((element) => {
                const rect = element.getBoundingClientRect();
                return (
                  rect.width > 0 &&
                  rect.right > innerWidth + 2 &&
                  getComputedStyle(element).position !== "fixed" &&
                  !element.closest(
                    ".admin-table-wrap,.reader-viewport,.reader-pdf-scroll",
                  )
                );
              })
              .slice(0, 8)
              .map((element) => `${element.tagName}.${element.className}`),
          }));
          expect(
            overflow.scroll,
            `${width} ${locale}${path}: ${JSON.stringify(overflow)}`,
          ).toBeLessThanOrEqual(width + 1);
          expect(
            await page.evaluate(
              () => matchMedia("(prefers-reduced-motion: reduce)").matches,
            ),
          ).toBe(true);
          if (locale === "kk" && path === "")
            await page.screenshot({
              path: `.local/quality-${width}-kk-home.png`,
              animations: "disabled",
              fullPage: true,
            });
          if (locale === "en" && (path === "" || path.startsWith("/read/")))
            await page.screenshot({
              path: `.local/quality-${width}-${path ? "reader" : "home"}.png`,
              animations: "disabled",
              fullPage: true,
            });
        }
      }
      expect(errors).toEqual([]);
      await page.goto("/en/catalog");
      await page.keyboard.press("Tab");
      const focus = await page.evaluate(() => {
        const element = document.activeElement;
        if (!element) return null;
        const style = getComputedStyle(element);
        return {
          tag: element.tagName,
          visible: element.matches(":focus-visible"),
          outline: parseFloat(style.outlineWidth),
          shadow: style.boxShadow,
        };
      });
      expect(focus?.visible).toBe(true);
      expect((focus?.outline ?? 0) > 0 || focus?.shadow !== "none").toBe(true);
    } finally {
      await deleteFixtureUser(user.id);
    }
  });
}
