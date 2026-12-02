import { expect, test } from "@playwright/test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  createFixtureUser,
  deleteFixtureUser,
  mutationHeaders as headers,
  qaDatabase,
  testBaseURL,
} from "./fixtures";

test.afterAll(async () => {
  await qaDatabase.$disconnect();
});

test("password-reset tokens expire, are single-use and revoke existing sessions", async ({
  request,
}) => {
  const user = await createFixtureUser(request);
  const newPassword = `New-password-${randomUUID()}!`;
  try {
    const expiredToken = randomBytes(32).toString("hex");
    await qaDatabase.actionToken.create({
      data: {
        userId: user.id,
        purpose: "reset",
        tokenHash: createHash("sha256").update(expiredToken).digest("hex"),
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    expect(
      (
        await request.post("/api/auth/reset-password", {
          headers,
          data: { token: expiredToken, password: newPassword },
        })
      ).status(),
    ).toBe(400);
    const token = randomBytes(32).toString("hex");
    await qaDatabase.actionToken.create({
      data: {
        userId: user.id,
        purpose: "reset",
        tokenHash: createHash("sha256").update(token).digest("hex"),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const attempts = await Promise.all([
      request.post("/api/auth/reset-password", {
        headers,
        data: { token, password: newPassword },
      }),
      request.post("/api/auth/reset-password", {
        headers,
        data: { token, password: newPassword },
      }),
    ]);
    expect(attempts.map((response) => response.status()).sort()).toEqual([
      200, 400,
    ]);
    expect((await request.get("/api/me")).status()).toBe(401);
    const login = await request.post("/api/auth/login", {
      headers,
      data: { email: user.email, password: newPassword },
    });
    expect(login.ok(), await login.text()).toBeTruthy();
    expect((await request.get("/api/me")).ok()).toBeTruthy();
    expect(
      (
        await request.post("/api/auth/reset-password", {
          headers,
          data: { token, password: newPassword },
        })
      ).status(),
    ).toBe(400);
    const stored = await qaDatabase.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { passwordHash: true },
    });
    expect(stored.passwordHash).not.toBe(newPassword);
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$/);
  } finally {
    await deleteFixtureUser(user.id);
  }
});

test("email-verification tokens cannot be reused or exchanged for reset tokens", async ({
  request,
}) => {
  const user = await createFixtureUser(request);
  try {
    await qaDatabase.user.update({
      where: { id: user.id },
      data: { emailVerified: null },
    });
    const token = randomBytes(32).toString("hex");
    await qaDatabase.actionToken.create({
      data: {
        userId: user.id,
        purpose: "verify",
        tokenHash: createHash("sha256").update(token).digest("hex"),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const wrongPurpose = await request.post("/api/auth/reset-password", {
      headers,
      data: { token, password: `New-password-${randomUUID()}!` },
    });
    expect(wrongPurpose.status()).toBe(400);
    expect(
      (
        await request.post("/api/auth/verify-email", {
          headers,
          data: { token },
        })
      ).ok(),
    ).toBeTruthy();
    expect(
      (await qaDatabase.user.findUniqueOrThrow({ where: { id: user.id } }))
        .emailVerified,
    ).not.toBeNull();
    expect(
      (
        await request.post("/api/auth/verify-email", {
          headers,
          data: { token },
        })
      ).status(),
    ).toBe(400);
  } finally {
    await deleteFixtureUser(user.id);
  }
});

test("an old-password login racing with a reset cannot leave a valid post-reset session", async ({
  request,
  playwright,
}) => {
  test.setTimeout(90_000);
  const oldPassword = `Old-password-${randomUUID()}!`;
  const newPassword = `New-password-${randomUUID()}!`;
  const user = await createFixtureUser(request, "USER", oldPassword);
  const racingLogin = await playwright.request.newContext({
    baseURL: testBaseURL,
  });
  const resetRequest = await playwright.request.newContext({
    baseURL: testBaseURL,
  });
  try {
    const token = randomBytes(32).toString("hex");
    await qaDatabase.actionToken.create({
      data: {
        userId: user.id,
        purpose: "reset",
        tokenHash: createHash("sha256").update(token).digest("hex"),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const [login, reset] = await Promise.all([
      racingLogin.post("/api/auth/login", {
        headers,
        data: { email: user.email, password: oldPassword },
      }),
      resetRequest.post("/api/auth/reset-password", {
        headers,
        data: { token, password: newPassword },
      }),
    ]);
    expect(reset.status(), await reset.text()).toBe(200);
    expect([200, 401]).toContain(login.status());
    expect(await qaDatabase.session.count({ where: { userId: user.id } })).toBe(
      0,
    );
    expect((await racingLogin.get("/api/me")).status()).toBe(401);
    expect((await request.get("/api/me")).status()).toBe(401);
    expect(
      (
        await request.post("/api/auth/login", {
          headers,
          data: { email: user.email, password: oldPassword },
        })
      ).status(),
    ).toBe(401);
    expect(
      (
        await request.post("/api/auth/login", {
          headers,
          data: { email: user.email, password: newPassword },
        })
      ).ok(),
    ).toBeTruthy();
  } finally {
    await racingLogin.dispose();
    await resetRequest.dispose();
    await deleteFixtureUser(user.id);
  }
});
