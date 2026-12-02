"use client";
import { useState } from "react";
import { Star, Trash2 } from "lucide-react";
import { dictionary, type Locale } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { mutate, ApiError } from "../api";
import { Button } from "../ui/button";
export function ReviewEditor({
  initial,
  bookId,
  locale,
  onChanged,
}: {
  initial: { id: string; rating: number; content: string } | null;
  bookId: string;
  locale: Locale;
  onChanged: () => void;
}) {
  const d = dictionary(locale);
  const [rating, setRating] = useState(initial?.rating ?? 5),
    [content, setContent] = useState(initial?.content ?? ""),
    [exists, setExists] = useState(Boolean(initial)),
    [pending, setPending] = useState(false),
    [message, setMessage] = useState(""),
    [failed, setFailed] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setFailed(false);
    try {
      await mutate(`/api/reviews/${bookId}`, "PUT", { rating, content });
      setExists(true);
      setMessage(d.reviewModeration);
      onChanged();
    } catch (e) {
      setFailed(true);
      setMessage(
        errorMessage(locale, e instanceof ApiError ? e.code : undefined),
      );
    } finally {
      setPending(false);
    }
  }
  async function remove() {
    if (!window.confirm(d.deleteConfirm)) return;
    setPending(true);
    setFailed(false);
    try {
      await mutate(`/api/reviews/${bookId}`, "DELETE");
      setExists(false);
      setContent("");
      setRating(5);
      setMessage(d.saved);
      onChanged();
    } catch (e) {
      setFailed(true);
      setMessage(
        errorMessage(locale, e instanceof ApiError ? e.code : undefined),
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <form className="review-form" onSubmit={submit}>
      <h3>{d.writeReview}</h3>
      <div className="rating-select" role="group" aria-label={d.rating}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            type="button"
            key={n}
            aria-label={`${n} / 5`}
            aria-pressed={rating === n}
            className={n <= rating ? "selected" : ""}
            onClick={() => setRating(n)}
          >
            <Star size={23} fill={n <= rating ? "currentColor" : "none"} />
          </button>
        ))}
      </div>
      <label className="field">
        <span>{d.writeReview}</span>
        <textarea
          required
          minLength={10}
          maxLength={4000}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder={d.reviewPlaceholder}
        />
      </label>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Button disabled={pending} size="small">
          {pending ? d.saving : d.submitReview}
        </Button>
        {exists && (
          <Button
            type="button"
            variant="ghost"
            size="small"
            disabled={pending}
            onClick={remove}
          >
            <Trash2 size={14} />
            {d.remove}
          </Button>
        )}
      </div>
      <p className="small" style={{ marginTop: 10 }}>
        {d.reviewModeration}
      </p>
      {message && (
        <p
          role={failed ? "alert" : "status"}
          className={`inline-message ${failed ? "error" : "success"}`}
        >
          {message}
        </p>
      )}
    </form>
  );
}
