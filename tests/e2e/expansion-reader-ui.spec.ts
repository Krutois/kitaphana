import { expect, test } from "@playwright/test";
import {
  createFixtureUser,
  deleteFixtureUser,
  qaDatabase,
  readerAction,
} from "./fixtures";

test.afterAll(async () => qaDatabase.$disconnect());

test("the complete Kazakh novel renders readable light, dark and sepia themes and restores the choice", async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  const user = await createFixtureUser(context.request);
  try {
    const source = await qaDatabase.bookSource.findUniqueOrThrow({
      where: {
        provider_externalId: {
          provider: "KAZAKH_VERIFIED",
          externalId: "toraygyrov-qamar-sulu",
        },
      },
    });
    await page.goto(`/en/read/${source.bookId}`);
    const body = page
      .frameLocator(".reader-viewport iframe")
      .first()
      .locator("body");
    await expect(body).toContainText("Жіңішке сымға тартқан әні қандай.", {
      timeout: 40000,
    });
    await readerAction(page, "Reading settings");
    const theme = page
      .getByRole("combobox")
      .filter({ has: page.locator('option[value="sepia"]') });
    const colors = [
      ["light", "rgb(250, 248, 243)", "rgb(40, 35, 30)"],
      ["dark", "rgb(18, 18, 24)", "rgb(231, 229, 235)"],
      ["sepia", "rgb(239, 228, 206)", "rgb(64, 52, 36)"],
    ];
    for (const [value, background, color] of colors) {
      await theme.selectOption(value);
      await expect
        .poll(() =>
          body.evaluate((element) => ({
            background: getComputedStyle(element).backgroundColor,
            color: getComputedStyle(element).color,
          })),
        )
        .toEqual({ background, color });
      await expect(body).toContainText("Жіңішке сымға тартқан әні қандай.");
    }
    await page.reload();
    await expect(body).toBeVisible({ timeout: 40000 });
    await readerAction(page, "Reading settings");
    await expect(theme).toHaveValue("sepia");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
  } finally {
    await deleteFixtureUser(user.id);
  }
});
