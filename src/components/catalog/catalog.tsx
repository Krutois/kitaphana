"use client";
import { useCallback, useEffect, useState, useRef, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Search,
  SlidersHorizontal,
  Grid2X2,
  List,
  X,
  ArrowLeft,
  ArrowRight,
} from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { dictionary, genreName, type Locale } from "@/i18n";
import type { Book, Genre, ApiResult } from "../types";
import { BookCard } from "../books/book-card";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/states";
import { usePreference, savePreference } from "../storage";
import { scaleMessages } from "@/i18n/scale-library";
import { bookLanguage } from "@/i18n/real-library";
import { modernLibraryMessages } from "@/i18n/modern-library";
import {
  catalogShelf,
  catalogShelves,
  fullBookMessages,
  type CatalogShelf,
} from "@/i18n/full-books";
export function Catalog({
  locale,
  result,
  genres,
  languages,
}: {
  locale: Locale;
  result: ApiResult<Book[]>;
  genres: Genre[];
  languages: string[];
}) {
  const d = dictionary(locale),
    params = useSearchParams(),
    router = useRouter(),
    path = usePathname();
  const m = scaleMessages(locale);
  const full = fullBookMessages(locale);
  const modern = modernLibraryMessages(locale);
  const shelf = catalogShelf(params.get("shelf"));
  const [isPending, startTransition] = useTransition();
  const queryParam = params.get("q") ?? "";
  const committedQuery = params.toString();
  const desiredQuery = useRef(committedQuery);
  const observedQuery = useRef(committedQuery);
  const pendingQueries = useRef<string[]>([]);
  const searchTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resultSummary = useRef<HTMLParagraphElement>(null);
  const requestedPage = useRef<number | null>(null);
  useEffect(() => {
    if (requestedPage.current === result.pagination?.page) {
      requestedPage.current = null;
      resultSummary.current?.focus({ preventScroll: true });
      resultSummary.current?.scrollIntoView({ block: "start" });
    }
  }, [result.pagination?.page]);
  const [draft, setDraft] = useState({
    value: queryParam,
    observed: queryParam,
    pending: [] as string[],
  });
  if (draft.observed !== queryParam) {
    const submittedIndex = draft.pending.indexOf(queryParam);
    setDraft({
      value: submittedIndex >= 0 ? draft.value : queryParam,
      observed: queryParam,
      pending:
        submittedIndex >= 0 ? draft.pending.slice(submittedIndex + 1) : [],
    });
  }
  const search = draft.value;
  const view = usePreference("kitaphana-catalog-view", "grid");
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const navigate = useCallback(
    (next: URLSearchParams) => {
      next.set("shelf", catalogShelf(next.get("shelf")));
      const query = next.toString();
      desiredQuery.current = query;
      pendingQueries.current.push(query);
      startTransition(() => {
        router.replace(`${path}${query ? `?${query}` : ""}`, { scroll: false });
      });
    },
    [path, router],
  );
  const update = useCallback(
    (key: string, value: string) => {
      if (key === "page") requestedPage.current = Number(value);
      if (key === "q")
        setDraft((previous) => ({
          ...previous,
          pending: [...previous.pending, value],
        }));
      const next = new URLSearchParams(desiredQuery.current);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key !== "page") next.delete("page");
      navigate(next);
    },
    [navigate, setDraft],
  );
  const clearFilters = useCallback(() => {
    if (searchTimeout.current) clearTimeout(searchTimeout.current);
    setDraft((previous) => ({
      value: "",
      observed: queryParam,
      pending: [...previous.pending, ""],
    }));
    navigate(new URLSearchParams({ shelf: "reading" }));
  }, [navigate, queryParam, setDraft]);
  const selectShelf = (nextShelf: CatalogShelf) => {
    const next = new URLSearchParams(desiredQuery.current);
    next.set("shelf", nextShelf);
    next.delete("page");
    next.delete("availability");
    next.delete("genre");
    next.delete("workType");
    navigate(next);
  };
  useEffect(() => {
    if (committedQuery === observedQuery.current) return;
    observedQuery.current = committedQuery;
    const submittedIndex = pendingQueries.current.indexOf(committedQuery);
    if (submittedIndex >= 0) {
      pendingQueries.current = pendingQueries.current.slice(submittedIndex + 1);
      if (!pendingQueries.current.length) desiredQuery.current = committedQuery;
    } else {
      pendingQueries.current = [];
      desiredQuery.current = committedQuery;
    }
  }, [committedQuery]);
  useEffect(() => {
    const restoreHistory = () => {
      if (searchTimeout.current) clearTimeout(searchTimeout.current);
      desiredQuery.current = window.location.search.slice(1);
      pendingQueries.current = [];
      setDraft({
        value: new URLSearchParams(window.location.search).get("q") ?? "",
        observed: queryParam,
        pending: [],
      });
    };
    window.addEventListener("popstate", restoreHistory);
    return () => window.removeEventListener("popstate", restoreHistory);
  }, [queryParam]);
  useEffect(() => {
    if (params.get("focus") === "search") input.current?.focus();
  }, [params]);
  useEffect(() => {
    if (search === (new URLSearchParams(desiredQuery.current).get("q") ?? ""))
      return;
    searchTimeout.current = setTimeout(() => update("q", search), 350);
    return () => {
      if (searchTimeout.current) clearTimeout(searchTimeout.current);
    };
  }, [search, queryParam, update]);
  const filters = (
    <aside className="catalog-sidebar">
      <h2>{d.filters}</h2>
      <label className="field">
        <span>{modern.period}</span>
        <select
          value={params.get("period") === "contemporary" ? "contemporary" : ""}
          onChange={(event) => update("period", event.target.value)}
        >
          <option value="">{modern.allPeriods}</option>
          <option value="contemporary">{modern.contemporary}</option>
        </select>
        {params.get("period") === "contemporary" && (
          <small>{modern.periodDescription}</small>
        )}
      </label>
      {shelf === "reading" && (
        <label className="field">
          <span>{full.workType}</span>
          <select
            value={params.get("workType") ?? ""}
            onChange={(event) => update("workType", event.target.value)}
          >
            <option value="">{full.allWorkTypes}</option>
            {(
              ["prose", "fiction", "novel", "novella", "nonfiction"] as const
            ).map((kind) => (
              <option key={kind} value={kind}>
                {full[kind]}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        <span>{d.genre}</span>
        <select
          value={params.get("genre") ?? ""}
          onChange={(e) => update("genre", e.target.value)}
        >
          <option value="">{d.allGenres}</option>
          {genres.map((g) => (
            <option key={g.id} value={g.slug}>
              {genreName(locale, g)}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>{d.bookLanguage}</span>
        <select
          value={params.get("language") ?? ""}
          onChange={(e) => update("language", e.target.value)}
        >
          <option value="">{d.allLanguages}</option>
          {languages.map((code) => (
            <option value={code} key={code}>
              {bookLanguage(locale, code)}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>{d.availability}</span>
        <select
          value={
            shelf === "reading"
              ? "AVAILABLE"
              : (params.get("availability") ?? "")
          }
          disabled={shelf === "reading"}
          onChange={(e) => update("availability", e.target.value)}
        >
          <option value="">{d.all}</option>
          <option value="AVAILABLE">{d.readable}</option>
          <option value="METADATA_ONLY">{d.metadataOnly}</option>
        </select>
        {shelf === "reading" && <small>{full.readingAvailability}</small>}
      </label>
      <label className="field">
        <span>{d.year}</span>
        <input
          type="number"
          min="1"
          max="2100"
          value={params.get("year") ?? ""}
          onChange={(e) => update("year", e.target.value)}
        />
      </label>
      <Button variant="ghost" size="small" onClick={clearFilters}>
        {d.clearFilters}
      </Button>
    </aside>
  );
  return (
    <div className="catalog-layout" aria-busy={isPending}>
      {filters}
      <div className="catalog-results">
        <nav className="catalog-shortcuts" aria-label={full.shelves}>
          {catalogShelves.map((section) => (
            <Button
              key={section}
              variant="secondary"
              size="small"
              aria-pressed={shelf === section}
              onClick={() => selectShelf(section)}
            >
              {full[section]}
            </Button>
          ))}
        </nav>
        <nav className="catalog-shortcuts" aria-label={m.browse}>
          {[
            {
              label: modern.contemporary,
              key: "period",
              value: "contemporary",
            },
            { label: d.newest, key: "sort", value: "newest" },
            { label: d.popularity, key: "sort", value: "popular" },
            { label: m.kazakh, key: "language", value: "kk" },
            { label: m.russian, key: "language", value: "ru" },
            { label: m.english, key: "language", value: "en" },
            ...(shelf !== "reading"
              ? [{ label: d.readable, key: "availability", value: "AVAILABLE" }]
              : []),
          ].map(({ label, key, value }) => (
            <Button
              key={label}
              variant="secondary"
              size="small"
              aria-pressed={
                (params.get(key) ?? (key === "sort" ? "newest" : "")) === value
              }
              onClick={() =>
                update(key, params.get(key) === value ? "" : value)
              }
            >
              {label}
            </Button>
          ))}
        </nav>
        <div className="catalog-toolbar">
          <div className="search-field">
            <label className="sr-only" htmlFor="catalog-search">
              {d.search}
            </label>
            <Search size={18} />
            <input
              ref={input}
              id="catalog-search"
              type="search"
              className="input"
              value={search}
              placeholder={d.query}
              onChange={(e) =>
                setDraft((previous) => ({ ...previous, value: e.target.value }))
              }
            />
          </div>
          <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Trigger asChild>
              <Button variant="secondary" className="catalog-mobile-filter">
                <SlidersHorizontal size={16} />
                {d.filters}
              </Button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="dialog-overlay" />
              <Dialog.Content className="filter-drawer">
                <div className="drawer-heading">
                  <Dialog.Title>{d.filters}</Dialog.Title>
                  <Dialog.Close asChild>
                    <Button variant="ghost" size="icon" aria-label={d.close}>
                      <X />
                    </Button>
                  </Dialog.Close>
                </div>
                <Dialog.Description className="sr-only">
                  {d.filters}
                </Dialog.Description>
                {filters}
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          <label className="sr-only" htmlFor="sort">
            {d.sort}
          </label>
          <select
            id="sort"
            value={params.get("sort") ?? "newest"}
            onChange={(e) => update("sort", e.target.value)}
          >
            <option value="newest">{d.newest}</option>
            <option value="title">{d.title}</option>
            <option value="popular">{d.popularity}</option>
            <option value="rating">{d.rating}</option>
          </select>
          <div className="view-buttons">
            {(["grid", "list"] as const).map((v) => (
              <Button
                key={v}
                variant="ghost"
                size="icon"
                className={view === v ? "active" : ""}
                aria-label={v === "grid" ? d.grid : d.list}
                aria-pressed={view === v}
                onClick={() => {
                  savePreference("kitaphana-catalog-view", v);
                }}
              >
                {v === "grid" ? <Grid2X2 size={18} /> : <List size={18} />}
              </Button>
            ))}
          </div>
        </div>
        <div className="catalog-result-summary">
          <p
            ref={resultSummary}
            tabIndex={-1}
            className="result-count"
            aria-live="polite"
          >
            {isPending
              ? d.loading
              : `${new Intl.NumberFormat(locale).format(result.pagination?.total ?? result.data.length)} ${d.results}`}
          </p>
          <label className="catalog-page-size">
            <span>{m.perPage}</span>
            <select
              value={String(result.pagination?.pageSize ?? 12)}
              onChange={(event) => update("pageSize", event.target.value)}
            >
              {[12, 24, 48].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        </div>
        {result.data.length ? (
          <div className={view === "grid" ? "book-grid" : "book-list"}>
            {result.data.map((book) => (
              <BookCard key={book.id} book={book} locale={locale} />
            ))}
          </div>
        ) : (
          <EmptyState
            title={shelf === "reading" ? full.readingEmpty : d.noBooks}
            description={
              shelf === "reading" ? full.readingEmptyDescription : d.noBooksDesc
            }
          >
            <Button variant="secondary" onClick={clearFilters}>
              {d.clearFilters}
            </Button>
          </EmptyState>
        )}
        {result.pagination && result.pagination.totalPages > 1 && (
          <nav className="pagination" aria-label={d.page}>
            <Button
              variant="secondary"
              size="small"
              disabled={result.pagination.page <= 1}
              onClick={() =>
                update("page", String(result.pagination!.page - 1))
              }
            >
              <ArrowLeft size={15} />
              {d.previous}
            </Button>
            <form
              className="catalog-page-jump"
              key={result.pagination.page}
              onSubmit={(event) => {
                event.preventDefault();
                const value = Number(
                  new FormData(event.currentTarget).get("page"),
                );
                if (
                  Number.isInteger(value) &&
                  value >= 1 &&
                  value <= result.pagination!.totalPages
                )
                  update("page", String(value));
              }}
            >
              <label>
                <span className="sr-only">{d.page}</span>
                <input
                  name="page"
                  type="number"
                  min="1"
                  max={result.pagination.totalPages}
                  defaultValue={result.pagination.page}
                  required
                />
              </label>
              <span>
                /{" "}
                {new Intl.NumberFormat(locale).format(
                  result.pagination.totalPages,
                )}
              </span>
              <Button
                variant="ghost"
                size="small"
                type="submit"
                disabled={isPending}
              >
                {m.go}
              </Button>
            </form>
            <Button
              variant="secondary"
              size="small"
              disabled={result.pagination.page >= result.pagination.totalPages}
              onClick={() =>
                update("page", String(result.pagination!.page + 1))
              }
            >
              {d.next}
              <ArrowRight size={15} />
            </Button>
          </nav>
        )}
      </div>
    </div>
  );
}
