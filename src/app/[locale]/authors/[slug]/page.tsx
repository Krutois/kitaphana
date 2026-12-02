import {
  requestedPage,
  ServerPagination,
} from "@/components/ui/server-pagination";
import { notFound } from "next/navigation";
import { getAuthorBySlug } from "@/lib/catalog";
import { dictionary, isLocale, genreName } from "@/i18n";
import { poetryMessages } from "@/i18n/poetry";
import { safeSourceUrl } from "@/i18n/real-library";
import Link from "next/link";
import { BookGrid } from "@/components/books/book-card";
import { AuthorPortrait } from "@/components/books/portrait";
import type { Book } from "@/components/types";
import { EmptyState } from "@/components/ui/states";
export const dynamic = "force-dynamic";
export default async function AuthorPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) notFound();
  const page = requestedPage((await searchParams).page);
  const author = await getAuthorBySlug(slug, page, 24);
  if (!author) notFound();
  const d = dictionary(locale);
  const m = poetryMessages(locale);
  const genres = [
    ...new Map(
      author.books
        .flatMap((book) => book.genres)
        .map((genre) => [genre.slug, genre]),
    ).values(),
  ];
  const sources = [
    ...new Map(
      author.books
        .flatMap((book) => book.sources)
        .filter((source) => safeSourceUrl(source.sourceUrl))
        .map((source) => [source.sourceUrl, source]),
    ).values(),
  ].slice(0, 8);
  return (
    <div className="container page-body">
      <div className="page-heading author-detail">
        <AuthorPortrait
          name={author.name}
          url={author.portraitUrl}
          locale={locale}
        />
        <div>
          <span className="eyebrow">{d.author}</span>
          <h1>{author.name}</h1>
          {author.biography && <p>{author.biography}</p>}
        </div>
      </div>
      {genres.length > 0 && (
        <section aria-label={m.genres}>
          <h2>{m.genres}</h2>
          <div className="category-list">
            {genres.map((genre) => (
              <Link
                className="category-chip"
                key={genre.slug}
                href={`/${locale}/catalog?shelf=bibliography&genre=${genre.slug}`}
              >
                {genreName(locale, genre)}
              </Link>
            ))}
          </div>
        </section>
      )}
      <section className="section">
        <div className="section-heading">
          <h2>{d.booksBy}</h2>
          <span>
            {new Intl.NumberFormat(locale).format(author.bookCount)} {d.results}
          </span>
        </div>
        {author.books.length ? (
          <BookGrid
            books={JSON.parse(JSON.stringify(author.books)) as Book[]}
            locale={locale}
          />
        ) : (
          <EmptyState title={d.noBooks} />
        )}
      </section>
      <ServerPagination
        locale={locale}
        page={page}
        pageSize={24}
        total={author.bookCount}
        path={`/${locale}/authors/${encodeURIComponent(slug)}`}
      />
      {sources.length > 0 && (
        <section className="section">
          <h2>{m.sources}</h2>
          <ul>
            {sources.map((source) => (
              <li key={source.sourceUrl}>
                <a
                  className="text-link"
                  href={source.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {source.sourceLabel ?? source.provider} · {source.externalId}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
