"use client";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { dictionary, type Locale } from "@/i18n";
import { useSession } from "../layout/session";
import { BookCover } from "./cover";
import { canReadBook } from "../types";
export function ContinueReading({ locale }: { locale: Locale }) {
  const { me } = useSession(),
    d = dictionary(locale);
  const history = me?.history.filter((item) => canReadBook(item.book)) ?? [];
  if (!history.length) return null;
  return (
    <section className="section">
      <div className="section-heading">
        <h2>{d.continueReading}</h2>
        <Link href={`/${locale}/library`}>
          {d.library}
          <ArrowRight size={16} />
        </Link>
      </div>
      <div className="continue-grid">
        {history.slice(0, 3).map((item) => (
          <Link
            key={item.id}
            className="continue-card"
            href={`/${locale}/read/${item.bookId}`}
          >
            <BookCover book={item.book} locale={locale} />
            <div>
              <span className="eyebrow">{d.reading}</span>
              <h3>{item.book.title}</h3>
              <p>{item.book.authors.map((a) => a.name).join(", ")}</p>
              <progress
                max={100}
                value={item.progressPercent}
                aria-label={d.progress}
              />
              <span className="small">
                {Math.round(item.progressPercent)}% · {d.resume}
              </span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
