import { notFound } from "next/navigation";
import { dictionary, isLocale } from "@/i18n";
import { SessionProvider } from "@/components/layout/session";
import { Chrome } from "@/components/layout/chrome";
export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const d = dictionary(locale);
  return (
    <SessionProvider>
      <a className="skip-link" href="#main">
        {d.catalog}
      </a>
      <Chrome locale={locale}>{children}</Chrome>
    </SessionProvider>
  );
}
