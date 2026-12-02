import { notFound } from "next/navigation";
import { isLocale } from "@/i18n";
import { AuthForm } from "@/components/auth/auth-form";
export default async function Reset({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const { token } = await searchParams;
  return <AuthForm locale={locale} mode="reset-password" token={token} />;
}
