import { notFound } from "next/navigation";
import { isLocale } from "@/i18n";
import { AuthForm } from "@/components/auth/auth-form";
export default async function Register({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <AuthForm locale={locale} mode="register" />;
}
