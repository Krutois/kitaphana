import type { NextAuthOptions } from "next-auth";
import { getServerSession } from "next-auth";
import { PrismaAdapter } from "@next-auth/prisma-adapter";
import { db } from "./db";
import { ApiError } from "./security";
export const sessionCookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  path: "/",
  secure:
    process.env.NODE_ENV === "production" ||
    (process.env.NEXTAUTH_URL ?? process.env.APP_URL)?.startsWith(
      "https://",
    ) === true,
} as const;
export const sessionCookieName = sessionCookieOptions.secure
  ? "__Secure-next-auth.session-token"
  : "next-auth.session-token";
export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(db),
  secret: process.env.NEXTAUTH_SECRET,
  session: { strategy: "database", maxAge: 30 * 24 * 60 * 60 },
  // Password authentication uses the validated custom route; no parallel magic-link flow.
  providers: [],
  pages: { signIn: "/kk/login" },
  cookies: {
    sessionToken: {
      name: sessionCookieName,
      options: sessionCookieOptions,
    },
  },
  callbacks: {
    async session({ session, user }) {
      if (session.user)
        Object.assign(session.user, {
          id: user.id,
          role: (user as { role?: string }).role ?? "USER",
        });
      return session;
    },
  },
};
export async function currentUser() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) return null;
  return db.user.findUnique({ where: { email: session.user.email } });
}
export async function requireUser() {
  const user = await currentUser();
  if (!user) throw new ApiError(401, "UNAUTHENTICATED", "Sign in to continue.");
  return user;
}
export async function requireEditor() {
  const user = await requireUser();
  if (!["EDITOR", "ADMIN"].includes(user.role))
    throw new ApiError(403, "FORBIDDEN", "Editor permission required.");
  return user;
}
export async function requireAdmin() {
  const user = await requireUser();
  if (user.role !== "ADMIN")
    throw new ApiError(403, "FORBIDDEN", "Administrator permission required.");
  return user;
}
