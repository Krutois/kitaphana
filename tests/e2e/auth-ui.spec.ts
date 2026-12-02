import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { compare } from "bcryptjs";
import { randomUUID } from "node:crypto";
import {
  deleteFixtureUser,
  mutationHeaders,
  qaDatabase,
  testBaseURL,
} from "./fixtures";

type Locale = "kk" | "ru" | "en";
type Credentials = { name: string; email: string; password: string };
type CatalogBook = { id: string; slug: string; title: string };

const locales: Locale[] = ["kk", "ru", "en"];
const copy = {
  kk: {
    login: "Кіру",
    register: "Тіркелу",
    registered: "Аккаунт дайын. Енді кіре аласыз.",
    invalid: "Пошта мен құпиясөзді тексеріңіз.",
    duplicate: /тіркел|аккаунт.*бар|бұрын/u,
  },
  ru: {
    login: "Войти",
    register: "Создать аккаунт",
    registered: "Аккаунт создан. Теперь вы можете войти.",
    invalid: "Проверьте почту и пароль.",
    duplicate: /уже|зарегистрирован|существует/u,
  },
  en: {
    login: "Sign in",
    register: "Create account",
    registered: "Your account is ready. You can sign in now.",
    invalid: "Check your email and password.",
    duplicate: /already|registered|account.*exists/i,
  },
};
const createdEmails = new Set<string>();

test.beforeAll(() => {
  const databaseUrl = process.env.DATABASE_URL;
  expect(
    databaseUrl,
    "Auth fixtures require the existing local QA database",
  ).toBeTruthy();
  for (const url of [databaseUrl!, testBaseURL]) {
    expect(["127.0.0.1", "localhost", "[::1]"]).toContain(
      new URL(url).hostname,
    );
  }
});

test.beforeEach(() => test.setTimeout(90_000));

test.afterEach(async () => {
  const users = await qaDatabase.user.findMany({
    where: { email: { in: [...createdEmails] } },
    select: { id: true },
  });
  for (const user of users) await deleteFixtureUser(user.id);
  createdEmails.clear();
});

test.afterAll(async () => qaDatabase.$disconnect());

function credentials(): Credentials {
  const identity = randomUUID();
  const email = `qa-auth-${identity}@example.test`;
  createdEmails.add(email);
  return {
    name: "QA Әлия Қазақ",
    email,
    password: `Qa-auth-${identity}!`,
  };
}

async function registerAccount(request: APIRequestContext) {
  const account = credentials();
  const response = await request.post("/api/auth/register", {
    headers: mutationHeaders,
    data: account,
  });
  expect(response.status()).toBe(201);
  expect((await response.json()).data.verificationRequired).toBe(false);
  return account;
}

async function submitAuth(
  page: Page,
  mode: "register" | "login",
  locale: Locale,
  account: Credentials,
) {
  const form = page.locator(".auth-form form");
  if (mode === "register")
    await form.locator('input[name="name"]').fill(account.name);
  await form.locator('input[name="email"]').fill(account.email);
  await form.locator('input[name="password"]').fill(account.password);
  const submitted = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === `/api/auth/${mode}`,
  );
  await form
    .getByRole("button", { name: copy[locale][mode], exact: true })
    .click();
  return submitted;
}

async function login(page: Page, account: Credentials, locale: Locale = "en") {
  await page.goto(`/${locale}/login`);
  const response = await submitAuth(page, "login", locale, account);
  expect(response.status()).toBe(200);
  await expect(page).toHaveURL(new RegExp(`/${locale}/library(?:\\?|$)`));
  await expect
    .poll(async () => (await page.request.get("/api/me")).status())
    .toBe(200);
}

async function readingBook(request: APIRequestContext): Promise<CatalogBook> {
  const response = await request.get("/api/books?shelf=reading&pageSize=1");
  expect(response.status()).toBe(200);
  const book = (await response.json()).data[0] as CatalogBook | undefined;
  expect(book, "Use an existing genuine readable book").toBeTruthy();
  return book!;
}

test("01 registration uses real localized forms and stores a valid password hash", async ({
  page,
}) => {
  for (const locale of locales) {
    const account = credentials();
    await page.goto(`/${locale}/register`);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(
      page.locator(`.auth-links a[href="/${locale}/login"]`),
    ).toBeVisible();
    const response = await submitAuth(page, "register", locale, account);
    expect(response.status()).toBe(201);
    const payload = await response.json();
    expect(payload.data.verificationRequired).toBe(false);
    expect(payload.data.user.email).toBe(account.email);
    expect(Object.hasOwn(payload.data.user, "passwordHash")).toBe(false);
    await expect(page.getByRole("status")).toHaveText(copy[locale].registered);
    const user = await qaDatabase.user.findUniqueOrThrow({
      where: { email: account.email },
    });
    expect(user.name).toBe(account.name);
    expect(user.role).toBe("USER");
    expect(/^\$2[aby]\$/.test(user.passwordHash ?? "")).toBe(true);
    expect(await compare(account.password, user.passwordHash!)).toBe(true);
    expect(
      await qaDatabase.user.count({ where: { email: account.email } }),
    ).toBe(1);
  }
});

test("02 correct password signs in through the real form with a persistent database session", async ({
  page,
  context,
}) => {
  const account = await registerAccount(context.request);
  await login(page, { ...account, email: account.email.toUpperCase() }, "ru");
  const me = (await (await context.request.get("/api/me")).json()).data;
  expect(me.user.email).toBe(account.email);
  const cookie = (await context.cookies()).find((entry) =>
    entry.name.endsWith("session-token"),
  );
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe("Lax");
  expect(Boolean(cookie && /^[a-f0-9]{64}$/.test(cookie.value))).toBe(true);
  expect(
    await qaDatabase.session.count({ where: { userId: me.user.id } }),
  ).toBe(1);
});

test("03 wrong passwords show localized errors and auth links retain kk ru en", async ({
  page,
  context,
}) => {
  const account = await registerAccount(context.request);
  for (const locale of locales) {
    await page.goto(`/${locale}/login`);
    await page.locator(`.auth-links a[href="/${locale}/register"]`).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/register$`));
    await page.locator(`.auth-links a[href="/${locale}/login"]`).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/login$`));
    for (const password of ["Wrong-password-12345!", "bad"]) {
      const response = await submitAuth(page, "login", locale, {
        ...account,
        password,
      });
      expect(response.status()).toBe(401);
      expect((await response.json()).error.code).toBe("INVALID_CREDENTIALS");
      await expect(page.locator(".auth-form").getByRole("alert")).toHaveText(
        copy[locale].invalid,
      );
      expect((await context.request.get("/api/me")).status()).toBe(401);
    }
  }
  const user = await qaDatabase.user.findUniqueOrThrow({
    where: { email: account.email },
  });
  expect(await qaDatabase.session.count({ where: { userId: user.id } })).toBe(
    0,
  );
});

test("04 a duplicate email shows a localized error without replacing the original account", async ({
  page,
  context,
}) => {
  for (const locale of locales) {
    const account = await registerAccount(context.request);
    const original = await qaDatabase.user.findUniqueOrThrow({
      where: { email: account.email },
    });
    await page.goto(`/${locale}/register`);
    const response = await submitAuth(page, "register", locale, {
      ...account,
      name: "QA Duplicate",
      email: account.email.toUpperCase(),
      password: `Different-${randomUUID()}!`,
    });
    expect(response.status()).toBe(409);
    expect((await response.json()).error.code).toBe("REGISTRATION_UNAVAILABLE");
    await expect(page.locator(".auth-form").getByRole("alert")).toContainText(
      copy[locale].duplicate,
    );
    const current = await qaDatabase.user.findUniqueOrThrow({
      where: { email: account.email },
    });
    expect(current.id).toBe(original.id);
    expect(current.passwordHash === original.passwordHash).toBe(true);
    expect(current.name).toBe(original.name);
    expect(
      await qaDatabase.user.count({ where: { email: account.email } }),
    ).toBe(1);
  }
});

test("05 the signed-in session survives an actual browser reload", async ({
  page,
  context,
}) => {
  const account = await registerAccount(context.request);
  await login(page, account);
  await page.goto("/en/profile");
  await expect(page.getByRole("main")).toContainText(account.email);
  await page.reload();
  await expect(page.getByRole("main")).toContainText(account.email);
  const me = await context.request.get("/api/me");
  expect(me.status()).toBe(200);
  expect((await me.json()).data.user.email).toBe(account.email);
});

test("06 real logout revokes the session and protected data remains unavailable after reload", async ({
  page,
  context,
}) => {
  const account = await registerAccount(context.request);
  await login(page, account);
  const user = await qaDatabase.user.findUniqueOrThrow({
    where: { email: account.email },
  });
  await page.goto("/en/profile");
  const loggedOut = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === "/api/auth/logout",
  );
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  expect((await loggedOut).status()).toBe(200);
  await expect(page).toHaveURL(/\/en\/?$/);
  expect((await context.request.get("/api/me")).status()).toBe(401);
  expect(await qaDatabase.session.count({ where: { userId: user.id } })).toBe(
    0,
  );
  await page.reload();
  await expect(
    page.locator("header").getByRole("link", { name: "Sign in", exact: true }),
  ).toBeVisible();
  await page.goto("/en/library");
  await expect(page.getByRole("main")).toContainText(/sign in/i);
  expect((await context.request.get("/api/library")).status()).toBe(401);
});

test("07 favorites added after real authentication persist across reload and library navigation", async ({
  page,
  context,
}) => {
  const account = await registerAccount(context.request);
  const book = await readingBook(context.request);
  await login(page, account);
  await page.goto(`/en/books/${book.slug}`);
  await page
    .locator(".detail-actions")
    .first()
    .getByRole("button", { name: "Add to favorites", exact: true })
    .click();
  await expect
    .poll(async () =>
      (await (await context.request.get("/api/favorites")).json()).data.some(
        (entry: { bookId: string }) => entry.bookId === book.id,
      ),
    )
    .toBe(true);
  await page.reload();
  await expect(
    page
      .locator(".detail-actions")
      .first()
      .getByRole("button", { name: "Remove favorite", exact: true }),
  ).toBeVisible();
  await page.goto("/en/library?tab=favorites");
  await expect(page.getByRole("main")).toContainText(book.title);
});

test("08 the personal library and selected reading status survive reload and a fresh login", async ({
  page,
  context,
}) => {
  const account = await registerAccount(context.request);
  const book = await readingBook(context.request);
  await login(page, account);
  await page.goto(`/en/books/${book.slug}`);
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
  await page.goto("/en/library?tab=WANT_TO_READ");
  await page
    .getByRole("combobox", {
      name: `Reading status: ${book.title}`,
      exact: true,
    })
    .selectOption("READING");
  await expect
    .poll(async () =>
      (
        await (await context.request.get("/api/library?status=READING")).json()
      ).data.some((entry: { bookId: string }) => entry.bookId === book.id),
    )
    .toBe(true);
  await page.goto("/en/library?tab=READING");
  await page.reload();
  await expect(page.getByRole("main")).toContainText(book.title);
  expect(
    (
      await context.request.post("/api/auth/logout", {
        headers: mutationHeaders,
        data: {},
      })
    ).status(),
  ).toBe(200);
  await login(page, account);
  await page.goto("/en/library?tab=READING");
  await expect(page.getByRole("main")).toContainText(book.title);
  await expect(
    page.getByRole("combobox", {
      name: `Reading status: ${book.title}`,
      exact: true,
    }),
  ).toHaveValue("READING");
});
