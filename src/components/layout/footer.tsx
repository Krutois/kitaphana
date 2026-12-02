"use client";
import Link from "next/link";
import { BookOpen, ArrowUpRight } from "lucide-react";
import { dictionary, type Locale } from "@/i18n";
import { LanguageSelect } from "./header";
import { libraryMessages } from "@/i18n/real-library";
export function Footer({ locale }: { locale: Locale }) {
  const d = dictionary(locale);
  return (
    <footer className="site-footer">
      <div className="container">
        <div className="footer-top">
          <div className="footer-brand">
            <Link className="brand" href={`/${locale}`}>
              <BookOpen size={25} strokeWidth={1.5} />
              KITAPHANA.
            </Link>
            <p>{d.footerText}</p>
          </div>
          <nav className="footer-links" aria-label={d.menu}>
            <Link href={`/${locale}/collections/kazakh-literature`}>
              {libraryMessages(locale).kazakhTitle}
              <ArrowUpRight size={13} />
            </Link>
            {(
              [
                "catalog",
                "collections",
                "about",
                "contact",
                "privacy",
                "terms",
              ] as const
            ).map((key) => (
              <Link key={key} href={`/${locale}/${key}`}>
                {d[key]}
                <ArrowUpRight size={13} />
              </Link>
            ))}
          </nav>
        </div>
        <div className="footer-bottom">
          <span>
            © {new Date().getFullYear()} KITAPHANA. {d.rights}
          </span>
          <LanguageSelect locale={locale} />
        </div>
      </div>
    </footer>
  );
}
