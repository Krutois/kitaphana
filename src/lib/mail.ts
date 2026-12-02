import nodemailer from "nodemailer";
import { ApiError } from "./security";
export const mailConfigured = () =>
  Boolean(process.env.EMAIL_SERVER && process.env.EMAIL_FROM);
export async function sendActionEmail(
  email: string,
  purpose: "reset" | "verify",
  token: string,
) {
  if (!mailConfigured())
    throw new ApiError(
      503,
      "EMAIL_UNAVAILABLE",
      "Email delivery is not configured.",
    );
  const origin = process.env.NEXTAUTH_URL ?? process.env.APP_URL;
  if (!origin) throw new Error("APP_URL is required");
  const url = new URL(
    `/kk/${purpose === "reset" ? "reset-password" : "verify-email"}`,
    origin,
  );
  url.searchParams.set("token", token);
  await nodemailer.createTransport(process.env.EMAIL_SERVER!).sendMail({
    from: process.env.EMAIL_FROM,
    to: email,
    subject:
      purpose === "reset"
        ? "KITAPHANA — password reset"
        : "KITAPHANA — verify email",
    text: `${purpose === "reset" ? "Reset your password" : "Verify your email"}: ${url.toString()}\nThis link expires in one hour. If you did not request it, ignore this email.`,
  });
}
