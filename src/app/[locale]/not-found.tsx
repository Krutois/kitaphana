"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { dictionary, isLocale } from "@/i18n";
export default function NotFound() {
  const value = usePathname().split("/")[1],
    locale = isLocale(value) ? value : "kk",
    d = dictionary(locale);
  return (
    <div className="container prose-page">
      <span className="eyebrow">KITAPHANA / 404</span>
      <h1>{d.notFoundTitle}</h1>
      <p>{d.notFoundText}</p>
      <Link href={`/${locale}/catalog`} className="button button-primary">
        {d.backHome}
      </Link>
    </div>
  );
}
