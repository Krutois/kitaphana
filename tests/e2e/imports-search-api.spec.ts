import { test, expect } from "@playwright/test";
test("full authentic Alice title search on fresh HTTP context", async ({
  request,
}) => {
  const response = await request.get(
    `/api/books?q=${encodeURIComponent("Alice's Adventures in Wonderland")}&language=en`,
  );
  expect(response.status()).toBe(200);
  const result = await response.json();
  expect(
    result.data.some(
      (book: { title: string }) =>
        book.title === "Alice's Adventures in Wonderland",
    ),
  ).toBe(true);
});
