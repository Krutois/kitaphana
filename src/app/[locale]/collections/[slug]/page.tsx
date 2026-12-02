import {
  requestedPage,
  ServerPagination,
} from "@/components/ui/server-pagination";
import { notFound } from "next/navigation";
import { getCollectionBySlug, getGenres } from "@/lib/catalog";
import { dictionary, isLocale, genreName } from "@/i18n";
import { BookGrid } from "@/components/books/book-card";
import type { Book } from "@/components/types";
import { EmptyState } from "@/components/ui/states";
import Link from "next/link";
export const dynamic = "force-dynamic";
export default async function CollectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) notFound();
  const page = requestedPage((await searchParams).page);
  const collection = await getCollectionBySlug(slug, page, 24);
  if (!collection) notFound();
  const d = dictionary(locale);
  const categories =
    slug === "kazakh-literature"
      ? (await getGenres()).filter(
          (genre) =>
            genre.slug.startsWith("kazakh-") &&
            genre.slug !== "kazakh-literature",
        )
      : [];
  return (
    <div className="container page-body">
      <div className="page-heading">
        <span className="eyebrow">
          {d.collections} / {collection.bookCount} {d.results}
        </span>
        <h1>{collection.title}</h1>
        <p>{collection.description}</p>
      </div>
      {categories.length > 0 && (
        <nav className="category-list" aria-label={collection.title}>
          {categories.map((genre) => (
            <Link
              className="category-chip"
              key={genre.id}
              href={`/${locale}/catalog?shelf=${genre.slug === "kazakh-poetry" ? "poetry" : "reading"}&language=kk&genre=${encodeURIComponent(genre.slug)}`}
            >
              {genreName(locale, genre)}
            </Link>
          ))}
        </nav>
      )}
      {collection.books.length ? (
        <BookGrid
          books={JSON.parse(JSON.stringify(collection.books)) as Book[]}
          locale={locale}
        />
      ) : (
        <EmptyState title={d.noBooks} />
      )}
      <ServerPagination
        locale={locale}
        page={page}
        pageSize={24}
        total={collection.bookCount}
        path={`/${locale}/collections/${encodeURIComponent(slug)}`}
      />
    </div>
  );
}
