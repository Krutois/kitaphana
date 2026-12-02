"use client";
import { usePathname } from "next/navigation";
import type { Locale } from "@/i18n";
import { Header } from "./header";
import { Footer } from "./footer";
export function Chrome({
  locale,
  children,
}: {
  locale: Locale;
  children: React.ReactNode;
}) {
  const reader = usePathname().includes("/read/");
  return (
    <>
      {!reader && <Header locale={locale} />}
      <main id="main" className="site-main">
        {children}
      </main>
      {!reader && <Footer locale={locale} />}
    </>
  );
}
