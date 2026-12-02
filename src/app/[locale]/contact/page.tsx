import { notFound } from "next/navigation";
import { isLocale } from "@/i18n";
import { Information } from "@/components/layout/information";
export default async function Contact({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <Information locale={locale} page="contact" />;
}
