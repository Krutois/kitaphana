import "dotenv/config";
import { PrismaClient, type Role } from "@prisma/client";
import { hash } from "bcryptjs";
import { randomUUID } from "node:crypto";
import type { APIRequestContext, Page } from "@playwright/test";

export async function readerAction(page: Page, name: string) {
  const action = page.getByRole("button", { name, exact: true });
  if (!(await action.isVisible())) {
    const tools = page.getByRole("button", {
      name: "Reading tools",
      exact: true,
    });
    if (
      (await tools.isVisible()) &&
      (await tools.getAttribute("aria-expanded")) !== "true"
    )
      await tools.click();
  }
  await action.click();
}

export const testBaseURL = process.env.TEST_BASE_URL ?? "http://127.0.0.1:3000";
export const mutationHeaders = { Origin: new URL(testBaseURL).origin };
export const qaDatabase = new PrismaClient();

function assertDevelopmentDatabase() {
  const url = process.env.DATABASE_URL;
  if (!url)
    throw new Error("DATABASE_URL is required for disposable QA fixtures.");
  const local = ["127.0.0.1", "localhost", "::1"].includes(
    new URL(url).hostname,
  );
  if (!local && process.env.QA_ALLOW_DB_FIXTURES !== "true") {
    throw new Error(
      "Refusing to create QA fixtures in a non-local database without QA_ALLOW_DB_FIXTURES=true.",
    );
  }
}

export async function createFixtureUser(
  request: APIRequestContext,
  role: Role = "USER",
  passwordOverride?: string,
) {
  assertDevelopmentDatabase();
  const suffix = randomUUID();
  const email = `qa-fixture-${suffix}@example.test`;
  const password = passwordOverride ?? `Qa-${suffix}!`;
  const user = await qaDatabase.user.create({
    data: {
      name: "QA fixture",
      email,
      role,
      emailVerified: new Date(),
      passwordHash: await hash(password, 12),
    },
  });
  const login = await request.post("/api/auth/login", {
    headers: mutationHeaders,
    data: { email, password },
  });
  if (!login.ok()) {
    await qaDatabase.user.delete({ where: { id: user.id } });
    throw new Error(`QA login failed: ${login.status()} ${await login.text()}`);
  }
  return user;
}

export async function deleteFixtureUser(id: string) {
  await qaDatabase.auditLog.deleteMany({ where: { actorId: id } });
  await qaDatabase.user.deleteMany({ where: { id } });
}
