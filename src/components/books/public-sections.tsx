import Link from "next/link";
import { ArrowRight, ArrowUpRight, BookOpen } from "lucide-react";
import { dictionary, genreName, type Locale } from "@/i18n";
import type { Book, Collection, Author, Genre } from "../types";
import { BookGrid } from "./book-card";
import { BookCover } from "./cover";
import { AuthorPortrait } from "./portrait";
export function BookSection({
  title,
  description,
  books,
  locale,
  href,
}: {
  title: string;
  description?: string;
  books: Book[];
  locale: Locale;
  href: string;
}) {
  if (!books.length) return null;
  const d = dictionary(locale);
  return (
    <section className="section book-strip">
      <div className="section-heading">
        <div>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        <Link href={href}>
          {d.viewAll}
          <ArrowRight size={15} />
        </Link>
      </div>
      <BookGrid books={books} locale={locale} />
    </section>
  );
}
export function CollectionCards({
  collections,
  locale,
}: {
  collections: Collection[];
  locale: Locale;
}) {
  const d = dictionary(locale);
  return (
    <div className="collections-grid">
      {collections.map((c, i) => (
        <Link
          className="collection-card"
          key={c.id}
          href={`/${locale}/collections/${c.slug}`}
        >
          <span className="eyebrow">
            {String(i + 1).padStart(2, "0")} /{" "}
            {c.bookCount ?? c.books?.length ?? 0} {d.results}
          </span>
          <h3>{c.title}</h3>
          <p>{c.description}</p>
          {c.books?.[0] && (
            <div className="collection-cover-composition">
              <BookCover book={c.books[0]} locale={locale} />
            </div>
          )}
          <ArrowUpRight size={23} strokeWidth={1} />
        </Link>
      ))}
    </div>
  );
}
export function AuthorCards({
  authors,
  locale,
}: {
  authors: Author[];
  locale: Locale;
}) {
  return (
    <div className="authors-grid">
      {authors.map((author) => (
        <Link
          className="author-card"
          key={author.id}
          href={`/${locale}/authors/${author.slug}`}
        >
          <AuthorPortrait
            name={author.name}
            url={author.portraitUrl}
            locale={locale}
          />
          <div>
            <h3>{author.name}</h3>
            {author.biography && <p>{author.biography}</p>}
          </div>
        </Link>
      ))}
    </div>
  );
}
export function GenreChips({
  genres,
  locale,
}: {
  genres: Genre[];
  locale: Locale;
}) {
  return (
    <div className="category-list">
      {genres.map((genre) => (
        <Link
          className="category-chip"
          key={genre.id}
          href={`/${locale}/catalog?shelf=${["poetry", "kazakh-poetry"].includes(genre.slug) ? "poetry" : "reading"}&genre=${genre.slug}`}
        >
          <BookOpen size={16} strokeWidth={1.3} />
          {genreName(locale, genre)}
          <ArrowUpRight size={13} />
        </Link>
      ))}
    </div>
  );
}
