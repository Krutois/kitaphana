"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Plus, Share2, Check } from "lucide-react";
import { dictionary, type Locale } from "@/i18n";
import { canReadBook, type Book } from "../types";
import { Button } from "../ui/button";
import { FavoriteButton } from "./book-card";
import { useSession } from "../layout/session";
import { mutate } from "../api";
export function BookActions({ book, locale }: { book: Book; locale: Locale }) {
  const d = dictionary(locale),
    { me, loading, error: sessionError, refresh } = useSession(),
    router = useRouter();
  const [pending, setPending] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState(false),
    [copied, setCopied] = useState(false);
  const shelfDisabled = pending || loading || Boolean(sessionError);
  async function shelf(status: string) {
    if (loading || sessionError) return;
    if (!me) {
      router.push(`/${locale}/login`);
      return;
    }
    setPending(true);
    setError(false);
    try {
      await mutate(`/api/library/${book.id}`, "PUT", { status });
      setMessage(d.saved);
      if (!(await refresh())) throw new Error("Unable to refresh library");
    } catch {
      setMessage(d.error);
      setError(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <div className="detail-actions">
        {canReadBook(book) ? (
          <Link
            className="button button-primary"
            href={`/${locale}/read/${book.id}`}
          >
            {d.read}
            <ArrowRight size={17} />
          </Link>
        ) : null}
        <Button
          variant="secondary"
          disabled={shelfDisabled}
          onClick={() => shelf("WANT_TO_READ")}
        >
          <Plus size={17} />
          {d.addLibrary}
        </Button>
        <FavoriteButton bookId={book.id} locale={locale} />
        <Button
          variant="ghost"
          size="icon"
          aria-label={copied ? d.copied : d.share}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(window.location.href);
              setCopied(true);
            } catch {
              setMessage(d.error);
              setError(true);
            }
          }}
        >
          {copied ? <Check size={19} /> : <Share2 size={19} />}
        </Button>
      </div>
      <div className="detail-actions" style={{ marginTop: 12 }}>
        <Button
          variant="ghost"
          size="small"
          disabled={shelfDisabled}
          onClick={() => shelf("READING")}
        >
          {d.reading}
        </Button>
        <Button
          variant="ghost"
          size="small"
          disabled={shelfDisabled}
          onClick={() => shelf("COMPLETED")}
        >
          {d.completed}
        </Button>
      </div>
      {message && (
        <p
          role="status"
          className={`inline-message ${error ? "error" : "success"}`}
        >
          {message}
        </p>
      )}
      {sessionError && (
        <p className="inline-message error" role="alert">
          {d.error}{" "}
          <Button variant="ghost" size="small" onClick={() => void refresh()}>
            {d.retry}
          </Button>
        </p>
      )}
    </>
  );
}
