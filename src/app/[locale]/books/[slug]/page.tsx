import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Star } from "lucide-react";
import type { Metadata } from "next";
import { getBookBySlug, getBooks } from "@/lib/catalog";
import { dictionary, genreName, isLocale } from "@/i18n";
import type { Book } from "@/components/types";
import { canReadBook } from "@/components/types";
import { bookLanguage, libraryMessages } from "@/i18n/real-library";
import { SourceAndRights } from "@/components/books/source-and-rights";
import { BookCover } from "@/components/books/cover";
import { BookActions } from "@/components/books/book-actions";
import { Reviews } from "@/components/books/reviews";
import { BookSection } from "@/components/books/public-sections";
import { poetryMessages } from "@/i18n/poetry";
import { OfficialAccessLinks } from "@/components/books/official-access-links";
export const dynamic = "force-dynamic";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const book = await getBookBySlug(slug);
  return book
    ? {
        title: book.title,
        description: book.description.slice(0, 160),
        openGraph: {
          title: book.title,
          description: book.description.slice(0, 160),
        },
      }
    : {};
}
export default async function BookPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) notFound();
  const record = await getBookBySlug(slug);
  if (!record) notFound();
  const book = JSON.parse(JSON.stringify(record)) as Book;
  if (
    book.poetryMembership?.collectionSlug &&
    book.poetryMembership.collectionSlug !== slug
  )
    redirect(
      `/${locale}/books/${encodeURIComponent(book.poetryMembership.collectionSlug)}#poem-${book.poetryMembership.position}`,
    );
  const poetry = poetryMessages(locale);
  const d = dictionary(locale),
    m = libraryMessages(locale),
    readable = canReadBook(book),
    related = await getBooks({ genre: book.genres[0]?.slug, pageSize: 6 });
  const metadata = [
    [d.bookLanguage, bookLanguage(locale, book.languageCode)],
    [d.publication, book.publicationYear],
    [d.publisher, book.publisher],
    [d.pages, book.pageCount],
    [d.isbn, book.isbn],
    [d.formats, book.files?.map((f) => f.format).join(", ")],
  ];
  return (
    <div className="container page-body">
      <section className="detail-hero">
        <div className="detail-cover">
          <BookCover book={book} priority locale={locale} />
          {!book.coverUrl && (
            <p className="cover-design-note">{m.catalogCover}</p>
          )}
        </div>
        <div className="detail-content">
          <span className="eyebrow">
            {book.genres.map((g) => genreName(locale, g)).join(" / ") ||
              d.books}
          </span>
          <h1>{book.title}</h1>
          <div className="detail-authors">
            {book.authors.map((a) => (
              <Link key={a.id} href={`/${locale}/authors/${a.slug}`}>
                {a.name}
              </Link>
            ))}
          </div>
          <div className="detail-meta">
            <span className={`badge ${readable ? "badge-readable" : ""}`}>
              {readable ? d.readable : d.metadataOnly}
            </span>
            {book.rating != null && (
              <span className="book-rating">
                <Star size={13} fill="currentColor" />
                {book.rating.toFixed(1)} · {book.reviewCount} {d.reviews}
              </span>
            )}
          </div>
          <BookActions book={book} locale={locale} />
          {book.poetryCollection && (
            <p>
              {poetry.selected} {book.poetryCollection.verifiedPoemCount}{" "}
              {poetry.poems}.
            </p>
          )}
          {!readable && (
            <p className="availability-note">{d.noReadingRights}</p>
          )}
          {!readable && (
            <OfficialAccessLinks
              links={book.officialAccessLinks}
              locale={locale}
            />
          )}
          {"sampleContent" in record && record.sampleContent && (
            <p className="availability-note">{d.sample}</p>
          )}
          <div className="detail-description">
            <h2>{d.description}</h2>
            <p>{book.description || m.noDescription}</p>
          </div>
          <dl className="metadata-grid">
            {metadata
              .filter(([, v]) => v != null && v !== "")
              .map(([label, value]) => (
                <div key={String(label)}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
          </dl>
          <SourceAndRights book={book} locale={locale} />
        </div>
      </section>
      <div className="detail-lower">
        <section>
          <h2>{d.biography}</h2>
          {book.authors.map((a) => (
            <div key={a.id} style={{ marginTop: 20 }}>
              <h3>
                <Link href={`/${locale}/authors/${a.slug}`}>{a.name}</Link>
              </h3>
              <p style={{ fontSize: 13, marginTop: 10 }}>{a.biography}</p>
            </div>
          ))}
        </section>
        <Reviews bookId={book.id} slug={book.slug} locale={locale} />
      </div>
      {book.poetryCollection && (
        <section className="section" aria-labelledby="poetry-contents">
          <h2 id="poetry-contents">{poetry.contents}</h2>
          <p>{poetry.selected}</p>
          <ol>
            {book.poetryCollection.poems.map((poem) => (
              <li
                key={poem.href}
                id={`poem-${poem.position}`}
                style={{ marginBlock: 16 }}
              >
                <strong>{poem.title}</strong>
                {" · "}
                <Link
                  className="text-link"
                  href={`/${locale}/read/${book.id}?section=${encodeURIComponent(poem.href)}`}
                >
                  {poetry.read}
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}
      <BookSection
        title={d.related}
        books={(JSON.parse(JSON.stringify(related.data)) as Book[])
          .filter((b) => b.id !== book.id)
          .slice(0, 6)}
        locale={locale}
        href={`/${locale}/catalog${book.genres[0] ? `?genre=${book.genres[0].slug}` : ""}`}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Book",
            name: book.title,
            author: book.authors
              .filter(
                (author) =>
                  !/^(Various|Anonymous|Unknown)$/i.test(author.name.trim()),
              )
              .map((author) => ({
                "@type": "Person",
                name: author.name,
              })),
            inLanguage: book.languageCode,
            ...(book.isbn ? { isbn: book.isbn } : {}),
          }).replace(/</g, "\u003c"),
        }}
      />
    </div>
  );
}
