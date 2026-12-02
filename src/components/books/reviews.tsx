"use client";
import Link from "next/link";
import { Star } from "lucide-react";
import { dictionary, type Locale } from "@/i18n";
import { useResource } from "../use-resource";
import { useSession } from "../layout/session";
import { Button } from "../ui/button";
import { ReviewEditor } from "./review-editor";
type Review = {
  id: string;
  rating: number;
  content: string;
  createdAt: string;
  user: { name: string };
};
export function Reviews({
  bookId,
  slug,
  locale,
}: {
  bookId: string;
  slug: string;
  locale: Locale;
}) {
  const d = dictionary(locale),
    { me } = useSession(),
    { data, error, loading, refresh } = useResource<Review[]>(
      `/api/books/${slug}/reviews`,
    );
  const own = useResource<Review | null>(me ? `/api/reviews/${bookId}` : null);
  return (
    <section>
      <h2>{d.reviews}</h2>
      {loading ? (
        <p className="small">{d.loading}</p>
      ) : error ? (
        <p className="inline-message error">{d.error}</p>
      ) : data?.length ? (
        <div className="review-list">
          {data.map((review) => (
            <article key={review.id} className="review">
              <div className="review-header">
                <strong>{review.user.name}</strong>
                <span className="book-rating">
                  <Star size={12} fill="currentColor" />
                  {review.rating}
                </span>
              </div>
              <p>{review.content}</p>
              <time dateTime={review.createdAt}>
                {new Intl.DateTimeFormat(locale).format(
                  new Date(review.createdAt),
                )}
              </time>
            </article>
          ))}
        </div>
      ) : (
        <p className="small" style={{ marginTop: 16 }}>
          {d.noReviews}
        </p>
      )}
      {me ? (
        own.loading ? (
          <p className="small">{d.loading}</p>
        ) : own.error ? (
          <div role="alert">
            <p className="inline-message error">{d.error}</p>
            <Button variant="ghost" onClick={own.refresh}>
              {d.retry}
            </Button>
          </div>
        ) : (
          <ReviewEditor
            key={own.data?.id ?? "new"}
            initial={own.data ?? null}
            bookId={bookId}
            locale={locale}
            onChanged={refresh}
          />
        )
      ) : (
        <p style={{ marginTop: 20, fontSize: 13 }}>
          <Link className="text-link" href={`/${locale}/login`}>
            {d.login}
          </Link>{" "}
          · {d.signInRequired}
        </p>
      )}
    </section>
  );
}
