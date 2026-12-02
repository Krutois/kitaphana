"use client";
import Link from "next/link";
import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BookOpen, ArrowRight, Trash2 } from "lucide-react";
import { dictionary, type Locale } from "@/i18n";
import type { LibraryItem, Book } from "../types";
import { canReadBook } from "../types";
import { useResource } from "../use-resource";
import { mutate } from "../api";
import { BookCard } from "../books/book-card";
import { Loading, ErrorState, EmptyState } from "../ui/states";
import { Button } from "../ui/button";
import { useSession } from "../layout/session";
export function Library({ locale }: { locale: Locale }) {
  const d = dictionary(locale),
    params = useSearchParams(),
    router = useRouter(),
    path = usePathname(),
    { refresh: refreshSession } = useSession();
  const tab = params.get("tab") ?? "ALL";
  function setTab(value: string) {
    const query = new URLSearchParams(params.toString());
    if (value === "ALL") query.delete("tab");
    else query.set("tab", value);
    router.replace(`${path}?${query.toString()}`, { scroll: false });
  }
  const [sort, setSort] = useState("newest"),
    [pending, setPending] = useState<string | null>(null),
    [error, setError] = useState(false);
  const resource = useResource<LibraryItem[]>("/api/library"),
    favorites = useResource<{ bookId: string; book: Book }[]>("/api/favorites");
  async function change(id: string, status?: string) {
    setPending(id);
    setError(false);
    try {
      if (tab === "favorites" && !status)
        await mutate(`/api/favorites/${id}`, "DELETE");
      else
        await mutate(
          `/api/library/${id}`,
          status ? "PUT" : "DELETE",
          status ? { status } : undefined,
        );
      resource.refresh();
      favorites.refresh();
      refreshSession();
    } catch {
      setError(true);
    } finally {
      setPending(null);
    }
  }
  if (resource.loading || favorites.loading) return <Loading locale={locale} />;
  if (resource.error || favorites.error)
    return (
      <ErrorState
        locale={locale}
        retry={() => {
          resource.refresh();
          favorites.refresh();
        }}
      />
    );
  const entries =
    tab === "favorites"
      ? (favorites.data ?? []).map(
          (f) =>
            ({
              id: f.bookId,
              bookId: f.bookId,
              book: f.book,
              status: "",
              progress: null,
            }) as LibraryItem,
        )
      : (resource.data ?? []).filter(
          (item) => tab === "ALL" || item.status === tab,
        );
  const sorted = [...entries].sort((a, b) =>
    sort === "title"
      ? a.book.title.localeCompare(b.book.title, locale)
      : new Date(b.updatedAt ?? 0).getTime() -
        new Date(a.updatedAt ?? 0).getTime(),
  );
  return (
    <>
      <div className="tabs" role="group" aria-label={d.library}>
        {[
          { key: "ALL", label: d.all },
          { key: "READING", label: d.reading },
          { key: "WANT_TO_READ", label: d.wantRead },
          { key: "COMPLETED", label: d.completed },
          { key: "favorites", label: d.favorites },
        ].map((item) => (
          <button
            key={item.key}
            className={`tab ${tab === item.key ? "active" : ""}`}
            type="button"
            aria-pressed={tab === item.key}
            onClick={() => setTab(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {error && (
        <p className="inline-message error" role="alert">
          {d.error}
        </p>
      )}
      {sorted.length ? (
        <>
          <div className="catalog-toolbar">
            <span className="result-count">
              {sorted.length} {d.results}
            </span>
            <label className="sr-only" htmlFor="shelf-sort">
              {d.sort}
            </label>
            <select
              style={{ marginLeft: "auto" }}
              id="shelf-sort"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="newest">{d.added}</option>
              <option value="title">{d.title}</option>
            </select>
          </div>
          <div className="shelf-grid">
            {sorted.map((item) => (
              <article className="shelf-item" key={item.bookId}>
                <BookCard book={item.book} locale={locale} />
                {item.progress && (
                  <div className="shelf-progress">
                    <progress
                      value={item.progress.progressPercent}
                      max={100}
                      aria-label={d.progress}
                    />
                    <span>{Math.round(item.progress.progressPercent)}%</span>
                  </div>
                )}
                {tab !== "favorites" && (
                  <label className="field" style={{ marginBottom: 0 }}>
                    <span className="sr-only">
                      {d.status}: {item.book.title}
                    </span>
                    <select
                      value={item.status}
                      disabled={pending === item.bookId}
                      onChange={(e) => change(item.bookId, e.target.value)}
                    >
                      <option value="WANT_TO_READ">{d.wantRead}</option>
                      <option value="READING">{d.reading}</option>
                      <option value="COMPLETED">{d.completed}</option>
                    </select>
                  </label>
                )}
                <div className="shelf-controls">
                  {canReadBook(item.book) && (
                    <Link
                      className="button button-secondary button-small"
                      href={`/${locale}/read/${item.bookId}`}
                    >
                      <BookOpen size={13} />
                      {d.resume}
                    </Link>
                  )}
                  <Button
                    variant="ghost"
                    size="small"
                    disabled={pending === item.bookId}
                    onClick={() => change(item.bookId)}
                    aria-label={`${tab === "favorites" ? d.removeFavorite : d.removeLibrary}: ${item.book.title}`}
                  >
                    <Trash2 size={13} />
                    {d.remove}
                  </Button>
                </div>
              </article>
            ))}
          </div>
        </>
      ) : (
        <EmptyState title={d.emptyLibrary} description={d.emptyLibraryDesc}>
          <Link className="button button-primary" href={`/${locale}/catalog`}>
            {d.browse}
            <ArrowRight size={15} />
          </Link>
        </EmptyState>
      )}
    </>
  );
}
