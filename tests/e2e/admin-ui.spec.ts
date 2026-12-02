import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createFixtureUser, deleteFixtureUser, qaDatabase } from "./fixtures";

test.afterAll(async () => {
  await qaDatabase.$disconnect();
});

test("administrator can maintain a draft through the UI and navigate on mobile", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(90_000);
  const user = await createFixtureUser(context.request, "ADMIN");
  const slug = `qa-browser-${randomUUID()}`;
  const title = `QA browser book ${slug.slice(-8)}`;
  try {
    await page.goto("/en/admin");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Behind the shelves.",
    );
    await expect(page.locator(".stats-grid .stat-card")).toHaveCount(5);
    await page
      .locator(".admin-nav")
      .getByRole("button", { name: "Books", exact: true })
      .click();
    await expect(page.getByRole("table")).toBeVisible();
    if (testInfo.project.name === "mobile") {
      await page
        .locator(".admin-nav")
        .getByRole("button", { name: "Genres", exact: true })
        .click();
      await expect
        .poll(() => page.getByRole("table").getByRole("row").count())
        .toBeGreaterThan(1);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth + 1,
        ),
      ).toBe(true);
      return;
    }
    await page.getByRole("button", { name: "Create", exact: true }).click();
    const form = page.locator("form.admin-form");
    await form.getByLabel("URL slug", { exact: true }).fill(slug);
    await form.getByLabel("Title", { exact: true }).fill(title);
    await form
      .getByLabel("About this book", { exact: true })
      .fill(
        "Original temporary metadata created by the real administrative browser form.",
      );
    await form.locator('input[name="languageCode"]').fill("en");
    await form
      .getByRole("group", { name: "Voices worth knowing", exact: true })
      .getByRole("searchbox")
      .fill("KITAPHANA Editorial");
    await form
      .getByRole("combobox", { name: "Visibility", exact: true })
      .selectOption("DRAFT");
    await form
      .getByRole("group", { name: "Voices worth knowing", exact: true })
      .getByRole("combobox")
      .selectOption({ label: "KITAPHANA Editorial" });
    await form
      .getByRole("checkbox", { name: "Technology", exact: true })
      .check();
    await form
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    const row = page.getByRole("row").filter({ hasText: title });
    await expect(row).toBeVisible();
    await expect(row).toContainText("Draft");
    await expect
      .poll(async () =>
        qaDatabase.book.findUnique({
          where: { slug },
          select: { visibility: true, title: true },
        }),
      )
      .toEqual({ visibility: "DRAFT", title });
    await row.getByRole("button", { name: "Edit", exact: true }).click();
    const renamed = `${title} updated`;
    await form.getByLabel("Title", { exact: true }).fill(renamed);
    await form
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    const updated = page.getByRole("row").filter({ hasText: renamed });
    await expect(updated).toBeVisible();
    page.once("dialog", (dialog) => {
      void dialog.accept();
    });
    await updated
      .getByRole("button", { name: `Archive: ${renamed}`, exact: true })
      .click();
    await expect(updated).toContainText("Archived");
    await expect
      .poll(
        async () =>
          (
            await qaDatabase.book.findUnique({
              where: { slug },
              select: { visibility: true },
            })
          )?.visibility,
      )
      .toBe("ARCHIVED");
  } finally {
    await qaDatabase.book.deleteMany({ where: { slug } });
    await deleteFixtureUser(user.id);
  }
});
