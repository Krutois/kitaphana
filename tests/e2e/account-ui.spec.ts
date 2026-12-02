import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { qaDatabase } from "./fixtures";

test.afterAll(async () => {
  await qaDatabase.$disconnect();
});

test("real account forms save favorites and shelves across navigation", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const email = `qa-ui-${randomUUID()}@example.test`;
  const password = `Qa-ui-${randomUUID()}!`;
  try {
    await page.goto("/en/register");
    await page.getByLabel("Display name", { exact: true }).fill("QA UI Reader");
    await page.getByLabel("Email address", { exact: true }).fill(email);
    await page.getByLabel(/^Password/).fill(password);
    await page
      .getByRole("button", { name: "Create account", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText(
      "Your account is ready",
    );
    await page.goto("/en/login");
    await page.getByLabel("Email address", { exact: true }).fill(email);
    await page.getByLabel(/^Password/).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    // Development cold compilation of the protected route can exceed the default assertion timeout.
    await expect(page).toHaveURL(/\/en\/library/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Your own little universe",
    );
    let book = (
      await (
        await context.request.get("/api/books", {
          params: {
            q: "Абай жолы",
            availability: "METADATA_ONLY",
            language: "kk",
          },
        })
      ).json()
    ).data.find(
      (candidate: { title: string }) => candidate.title === "Абай жолы",
    );
    expect(book, "The protected work must remain metadata-only").toBeTruthy();
    await page.goto(`/en/books/${book.slug}`);
    await expect(
      page
        .getByRole("main")
        .getByRole("link", { name: "Start reading", exact: true }),
    ).toHaveCount(0);
    await page
      .locator(".detail-actions")
      .first()
      .getByRole("button", { name: "Add to favorites", exact: true })
      .click();
    await expect(
      page
        .locator(".detail-actions")
        .first()
        .getByRole("button", { name: "Remove favorite", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Add to my library", exact: true })
      .click();
    await expect
      .poll(async () =>
        (await (await context.request.get("/api/library")).json()).data.some(
          (entry: { bookId: string }) => entry.bookId === book.id,
        ),
      )
      .toBe(true);
    await page.goto("/en/library?tab=favorites");
    await expect(page.getByRole("main")).toContainText(book.title);
    await page.goto("/en/library?tab=WANT_TO_READ");
    await page
      .getByRole("combobox", { name: `Reading status: ${book.title}` })
      .selectOption("COMPLETED");
    await expect
      .poll(async () =>
        (
          await (
            await context.request.get("/api/library?status=COMPLETED")
          ).json()
        ).data.some((entry: { bookId: string }) => entry.bookId === book.id),
      )
      .toBe(true);
    await page.goto("/en/library?tab=COMPLETED");
    await expect(page.getByRole("main")).toContainText(book.title);
    await page.goto("/en/profile");
    await expect(page.getByRole("main")).toContainText(email);
    expect(
      (await (await context.request.get("/api/me")).json()).data.statistics,
    ).toMatchObject({ completed: 1, favorites: 1 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
    // The same persisted favorite appears in several home sections. All instances
    // must follow changes made through either card, rather than retain stale optimism.
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/en");
    const repeatedHref = await page
      .locator("article.book-card h3 a")
      .evaluateAll((links) => {
        const counts = new Map<string, number>();
        for (const link of links) {
          const href = link.getAttribute("href")!;
          counts.set(href, (counts.get(href) ?? 0) + 1);
        }
        return [...counts].find(([, count]) => count >= 2)?.[0];
      });
    expect(repeatedHref).toBeTruthy();
    book = (
      await (
        await context.request.get(
          `/api/books/${repeatedHref!.split("/").at(-1)}`,
        )
      ).json()
    ).data;
    await page.goto(repeatedHref!);
    await page
      .locator(".detail-actions")
      .first()
      .getByRole("button", { name: "Add to favorites", exact: true })
      .click();
    await expect(
      page
        .locator(".detail-actions")
        .first()
        .getByRole("button", { name: "Remove favorite", exact: true }),
    ).toBeVisible();
    await page.goto("/en");
    const copies = page.locator("article.book-card").filter({
      has: page.locator(`h3 a[href="/en/books/${book.slug}"]`),
    });
    const buttons = copies.locator("button.favorite-button");
    await expect.poll(() => buttons.count()).toBeGreaterThanOrEqual(2);
    for (const button of await buttons.all()) {
      await expect(button).toHaveAttribute("aria-pressed", "true");
    }
    await buttons.nth(0).click();
    for (const button of await buttons.all()) {
      await expect(button).toHaveAttribute("aria-pressed", "false");
    }
    await expect
      .poll(async () =>
        (await (await context.request.get("/api/favorites")).json()).data.some(
          (entry: { bookId: string }) => entry.bookId === book.id,
        ),
      )
      .toBe(false);
    await buttons.nth(1).click();
    for (const button of await buttons.all()) {
      await expect(button).toHaveAttribute("aria-pressed", "true");
    }
    await expect
      .poll(async () =>
        (await (await context.request.get("/api/favorites")).json()).data.some(
          (entry: { bookId: string }) => entry.bookId === book.id,
        ),
      )
      .toBe(true);
  } finally {
    await qaDatabase.user.deleteMany({ where: { email } });
  }
});
