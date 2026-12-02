"use client";
import Link from "next/link";
import { Heart, Star } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { dictionary, type Locale } from "@/i18n";
import { useSession } from "../layout/session";
import { mutate } from "../api";
import { canReadBook, type Book } from "../types";
import { bookLanguage } from "@/i18n/real-library";
import { BookCover } from "./cover";
import { poetryMessages } from "@/i18n/poetry";
export function FavoriteButton({
  bookId,
  locale,
}: {
  bookId: string;
  locale: Locale;
}) {
  const { favorites, me, loading, error: sessionError, refresh } = useSession(),
    d = dictionary(locale),
    router = useRouter();
  const [pending, setPending] = useState(false),
    [optimistic, setOptimistic] = useState<boolean | null>(null),
    [error, setError] = useState(false);
  const selected = optimistic ?? favorites.has(bookId);
  async function toggle() {
    if (loading || sessionError) return;
    if (!me) {
      router.push(`/${locale}/login`);
      return;
    }
    const previous = selected;
    setOptimistic(!previous);
    setPending(true);
    setError(false);
    try {
      await mutate(
        `/api/favorites/${bookId}`,
        previous ? "DELETE" : "PUT",
        previous ? undefined : {},
      );
      if (!(await refresh())) throw new Error("Unable to refresh favorites");
      setOptimistic(null);
    } catch {
      setOptimistic(null);
      setError(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className={`favorite-button ${selected ? "is-favorite" : ""}`}
        aria-label={selected ? d.removeFavorite : d.addFavorite}
        aria-pressed={selected}
        disabled={pending || loading || Boolean(sessionError)}
        onClick={toggle}
        title={selected ? d.removeFavorite : d.addFavorite}
      >
        <Heart size={17} fill={selected ? "currentColor" : "none"} />
      </button>
      {(error || sessionError) && (
        <span className="card-error" role="alert">
          {d.error}
          {sessionError && (
            <button type="button" onClick={() => void refresh()}>
              {d.retry}
            </button>
          )}
        </span>
      )}
    </>
  );
}
export function BookCard({
  book,
  locale,
  priority = false,
}: {
  book: Book;
  locale: Locale;
  priority?: boolean;
}) {
  const d = dictionary(locale);
  const readable = canReadBook(book);
  const formats = [...new Set(book.files?.map((file) => file.format))].join(
    " / ",
  );
  return (
    <article className="book-card">
      <div className="book-card-art">
        <Link
          href={`/${locale}/books/${book.slug}`}
          tabIndex={-1}
          aria-hidden="true"
        >
          <BookCover book={book} priority={priority} locale={locale} />
        </Link>
        <FavoriteButton bookId={book.id} locale={locale} />
      </div>
      <div className="book-card-info">
        <h3>
          <Link href={`/${locale}/books/${book.slug}`}>{book.title}</Link>
        </h3>
        <p>{book.authors.map((a) => a.name).join(", ")}</p>
        <div className="book-card-availability">
          <span>{bookLanguage(locale, book.languageCode)}</span>
          <span className={readable ? "book-readable" : ""}>
            {readable ? formats : d.metadataOnly}
          </span>
        </div>
        {book.poetryCollection && (
          <span className="badge">
            {book.poetryCollection.verifiedPoemCount}{" "}
            {poetryMessages(locale).poems}
          </span>
        )}
        {book.rating != null && (
          <span className="book-rating">
            <Star size={12} fill="currentColor" />
            {book.rating.toFixed(1)}
            <span>({book.reviewCount})</span>
          </span>
        )}
      </div>
    </article>
  );
}
export function BookGrid({ books, locale }: { books: Book[]; locale: Locale }) {
  return (
    <div className="book-grid">
      {books.map((book) => (
        <BookCard key={book.id} book={book} locale={locale} />
      ))}
    </div>
  );
}
