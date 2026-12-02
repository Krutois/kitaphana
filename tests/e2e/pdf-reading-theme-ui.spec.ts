import { expect, test } from "@playwright/test";
import {
  createFixtureUser,
  deleteFixtureUser,
  qaDatabase,
  readerAction,
} from "./fixtures";

test.afterAll(async () => qaDatabase.$disconnect());

test("PDF themes colour the actual page, preserve original colours and reset page scrolling", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  const user = await createFixtureUser(context.request);
  try {
    const source = await qaDatabase.bookSource.findUniqueOrThrow({
      where: {
        provider_externalId: { provider: "GUTENBERG", externalId: "21076" },
      },
    });
    await page.goto(`/en/read/${source.bookId}`);
    const region = page.locator(".reader-pdf-scroll");
    const canvas = page.locator("canvas.reader-pdf");
    await expect(region).toHaveAttribute("data-rendered-page", "1", {
      timeout: 40000,
    });
    await readerAction(page, "Reading settings");
    const theme = page
      .getByRole("combobox")
      .filter({ has: page.locator('option[value="sepia"]') });
    const original = page.getByRole("checkbox", {
      name: "Original PDF colours",
      exact: true,
    });
    await expect(original).not.toBeChecked();
    const pixel = () =>
      canvas.evaluate((element: HTMLCanvasElement) => {
        const data = element.getContext("2d")!.getImageData(0, 0, 1, 1).data;
        return Array.from(data).slice(0, 3);
      });
    for (const [name, rgb] of [
      ["light", [250, 248, 243]],
      ["sepia", [239, 228, 206]],
      ["dark", [18, 18, 24]],
    ] as const) {
      await theme.selectOption(name);
      await expect
        .poll(async () => {
          const actual = await pixel();
          return Math.max(
            ...actual.map((value, i) => Math.abs(value - rgb[i])),
          );
        })
        .toBeLessThanOrEqual(2);
      await expect(region).toHaveAttribute("aria-busy", "false");
    }
    await original.check();
    await expect.poll(pixel).toEqual([255, 255, 255]);
    await expect(region).toHaveAttribute("aria-busy", "false");
    const zoom = page.getByRole("slider", { name: "Zoom", exact: true });
    await zoom.fill("200");
    await expect(region).toHaveAttribute("aria-busy", "false");
    await readerAction(page, "Reading settings");
    await region.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect
      .poll(() => region.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(20);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(region).toHaveAttribute("data-rendered-page", "2");
    await expect
      .poll(() => region.evaluate((element) => element.scrollTop))
      .toBe(0);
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
    await page.reload();
    await expect(region).toHaveAttribute("data-rendered-page", "2", {
      timeout: 40000,
    });
    await expect.poll(pixel).toEqual([255, 255, 255]);
    await readerAction(page, "Reading settings");
    await expect(original).toBeChecked();
    await expect(theme).toHaveValue("dark");
    await page.screenshot({
      path: `.local/pdf-theme-${test.info().project.name}.png`,
      fullPage: true,
    });
  } finally {
    await deleteFixtureUser(user.id);
  }
});
