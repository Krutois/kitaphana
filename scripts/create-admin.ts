import "dotenv/config";
import { hash } from "bcryptjs";
import { z } from "zod";
import { db } from "../src/lib/db";
import { password } from "../src/lib/validation";
async function main() {
  const email = z.string().email().parse(process.env.ADMIN_EMAIL).toLowerCase();
  const secret = password.parse(process.env.ADMIN_PASSWORD);
  const existing = await db.user.findUnique({ where: { email } });
  if (existing)
    throw new Error(
      "Account already exists. Change role using an authorized administrator; this script never overwrites accounts.",
    );
  const user = await db.user.create({
    data: {
      email,
      name: process.env.ADMIN_NAME ?? "Library administrator",
      passwordHash: await hash(secret, 12),
      role: "ADMIN",
      emailVerified: new Date(),
    },
  });
  await db.auditLog.create({
    data: {
      actorId: user.id,
      action: "BOOTSTRAP_ADMIN",
      entity: "User",
      entityId: user.id,
    },
  });
  console.log("Administrator created. No password has been written to logs.");
}
main()
  .catch(() => {
    console.error(
      "Administrator creation failed. Check ADMIN_EMAIL, ADMIN_PASSWORD (12–72 UTF-8 bytes), and whether the account already exists.",
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
