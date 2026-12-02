"use client";
import { useState } from "react";
import {
  Plus,
  Pencil,
  Archive,
  Trash2,
  Upload,
  Check,
  Shield,
  RefreshCw,
  Search,
} from "lucide-react";
import { dictionary, genreName, type Locale } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { OrderedPicker } from "./ordered-picker";
import { useResource } from "../use-resource";
import { useSession } from "../layout/session";
import { api, mutate, ApiError } from "../api";
import { Button } from "../ui/button";
import { ErrorState, Loading, EmptyState } from "../ui/states";
import { libraryMessages } from "@/i18n/real-library";
type Resource =
  | "metrics"
  | "books"
  | "authors"
  | "genres"
  | "collections"
  | "reviews"
  | "users"
  | "uploads"
  | "audit";
type Row = Record<string, unknown>;
function str(value: unknown) {
  return value == null ? "" : String(value);
}
function nestedName(value: unknown) {
  if (value && typeof value === "object") {
    const v = value as Row;
    return str(v.title ?? v.name ?? v.email ?? v.id);
  }
  return str(value);
}
function ids(value: unknown) {
  return Array.isArray(value)
    ? value
        .map((v) =>
          typeof v === "string" ? v : str((v as Row).id ?? (v as Row).bookId),
        )
        .join(", ")
    : "";
}
export function Admin({
  locale,
  initialResource = "metrics",
}: {
  locale: Locale;
  initialResource?: Resource;
}) {
  const d = dictionary(locale),
    { me } = useSession();
  const [resource, setResource] = useState<Resource>(initialResource),
    [bookQuery, setBookQuery] = useState(""),
    [bookPage, setBookPage] = useState(1),
    [editing, setEditing] = useState<Row | null>(null),
    [creating, setCreating] = useState(false),
    [pending, setPending] = useState(false),
    [message, setMessage] = useState(""),
    [failed, setFailed] = useState(false),
    [uploadKind, setUploadKind] = useState("book");
  const list = useResource<Row[] | Record<string, number>>(
    `/api/admin/${resource}${resource === "books" ? `?page=${bookPage}&pageSize=25&q=${encodeURIComponent(bookQuery)}` : resource === "authors" ? `?q=${encodeURIComponent(bookQuery)}` : ""}`,
  );
  const bookOptions = useResource<{ id: string; title: string }[]>(
    "/api/admin/books?options=1&limit=1000",
  );
  const authorOptions = useResource<{ id: string; name: string }[]>(
    "/api/admin/authors?options=1",
  );
  const genreOptions = useResource<
    {
      id: string;
      name: string;
      nameRu?: string | null;
      nameEn?: string | null;
    }[]
  >("/api/genres");
  const names: Record<Resource, string> = {
    metrics: d.metrics,
    books: d.books,
    authors: d.authors,
    genres: d.genres,
    collections: d.collections,
    reviews: d.reviews,
    users: d.users,
    uploads: d.uploads,
    audit: d.audit,
  };
  const tabs: Resource[] = [
    "metrics",
    "books",
    "authors",
    "genres",
    "collections",
    "reviews",
    "uploads",
    "audit",
    ...(me?.user.role === "ADMIN" ? ["users" as const] : []),
  ];
  const rows = Array.isArray(list.data) ? list.data : [];
  async function run(action: () => Promise<unknown>) {
    setPending(true);
    setMessage("");
    setFailed(false);
    try {
      await action();
      setMessage(d.saved);
      setEditing(null);
      setCreating(false);
      list.refresh();
      bookOptions.refresh();
      authorOptions.refresh();
      genreOptions.refresh();
    } catch (e) {
      setFailed(true);
      setMessage(
        errorMessage(locale, e instanceof ApiError ? e.code : undefined),
      );
    } finally {
      setPending(false);
    }
  }
  function deleteRow(row: Row) {
    if (!window.confirm(d.deleteConfirm)) return;
    void run(() => mutate(`/api/admin/${resource}/${row.id}`, "DELETE"));
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    let payload: Row = {};
    if (resource === "books") {
      payload = {
        slug: values.get("slug"),
        title: values.get("title"),
        description: values.get("description"),
        languageCode: values.get("languageCode"),
        visibility: values.get("visibility"),
        readingAvailability: values.get("readingAvailability"),
        authorIds: values.getAll("authorIds"),
        genreIds: values.getAll("genreIds"),
        publicationYear: values.get("publicationYear")
          ? Number(values.get("publicationYear"))
          : null,
        pageCount: values.get("pageCount")
          ? Number(values.get("pageCount"))
          : null,
        isbn: values.get("isbn") || null,
        publisher: values.get("publisher") || null,
        coverUrl: values.get("coverUrl") || null,
      };
    } else if (resource === "authors") {
      payload = {
        slug: values.get("slug"),
        name: values.get("name"),
        biography: values.get("biography"),
        portraitUrl: values.get("portraitUrl") || null,
      };
    } else if (resource === "genres") {
      payload = {
        slug: values.get("slug"),
        name: values.get("name"),
        nameRu: values.get("nameRu") || null,
        nameEn: values.get("nameEn") || null,
        description: values.get("description"),
      };
    } else if (resource === "collections") {
      payload = {
        slug: values.get("slug"),
        title: values.get("title"),
        description: values.get("description"),
        coverUrl: values.get("coverUrl") || null,
        published: values.get("published") === "on",
        bookIds: values.getAll("bookIds"),
      };
    }
    const id = editing?.id;
    void run(() =>
      mutate(
        `/api/admin/${resource}${id ? `/${id}` : ""}`,
        id ? "PATCH" : "POST",
        payload,
      ),
    );
  }
  async function submitUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    if (uploadKind === "cover") values.set("kind", "cover");
    void run(() => api("/api/admin/uploads", { method: "POST", body: values }));
  }
  const row = editing ?? {};
  const field = (
    name: string,
    label: string,
    type = "text",
    required = false,
  ) => (
    <label className="field" key={name}>
      <span>{label}</span>
      <input
        type={type}
        name={name}
        defaultValue={str(row[name])}
        required={required}
        min={type === "number" ? 1 : undefined}
        pattern={name === "slug" ? "[a-z0-9]+(?:-[a-z0-9]+)*" : undefined}
      />
    </label>
  );
  const text = (name: string, label: string) => (
    <label className="field full" key={name}>
      <span>{label}</span>
      <textarea name={name} defaultValue={str(row[name])} />
    </label>
  );
  const select = (
    name: string,
    label: string,
    options: [string, string][],
    fallback: string,
  ) => (
    <label className="field" key={name}>
      <span>{label}</span>
      <select name={name} defaultValue={str(row[name]) || fallback}>
        {options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
  const formVisible = creating || Boolean(editing);
  const metrics = !Array.isArray(list.data) ? list.data : null;
  return (
    <div className="admin-layout">
      <aside className="admin-nav" aria-label={d.admin}>
        {tabs.map((tab) => (
          <button
            type="button"
            key={tab}
            className={`tab ${resource === tab ? "active" : ""}`}
            aria-pressed={resource === tab}
            onClick={() => {
              setResource(tab);
              setBookQuery("");
              setBookPage(1);
              setEditing(null);
              setCreating(false);
              setMessage("");
            }}
          >
            {names[tab]}
          </button>
        ))}
      </aside>
      <div>
        <div className="admin-toolbar">
          <h2>{names[resource]}</h2>
          <div style={{ display: "flex", gap: 8 }}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={d.retry}
              onClick={list.refresh}
            >
              <RefreshCw size={17} />
            </Button>
            {["books", "authors", "genres", "collections"].includes(
              resource,
            ) && (
              <Button
                size="small"
                onClick={() => {
                  setCreating(true);
                  setEditing(null);
                  setMessage("");
                }}
              >
                <Plus size={15} />
                {d.create}
              </Button>
            )}
          </div>
        </div>
        {["books", "authors"].includes(resource) && (
          <div className="admin-book-search">
            <label className="search-field">
              <Search size={17} />
              <span className="sr-only">{d.search}</span>
              <input
                type="search"
                value={bookQuery}
                placeholder={d.query}
                onChange={(event) => {
                  setBookQuery(event.target.value);
                  setBookPage(1);
                }}
              />
            </label>
          </div>
        )}
        <p className="admin-notice">
          <Shield
            size={13}
            style={{
              display: "inline",
              verticalAlign: "middle",
              marginRight: 7,
            }}
          />
          {d.adminWarning}
        </p>
        {message && (
          <p
            className={`inline-message ${failed ? "error" : "success"}`}
            role={failed ? "alert" : "status"}
            style={{ marginBottom: 20 }}
          >
            {message}
          </p>
        )}
        {formVisible && (
          <form
            className="admin-form"
            key={`${resource}-${str(editing?.id)}`}
            onSubmit={submit}
          >
            <h3 style={{ marginBottom: 25 }}>
              {editing ? d.edit : d.create} · {names[resource]}
            </h3>
            <div className="admin-form-grid">
              {field("slug", d.slug, "text", true)}
              {field(
                resource === "authors" || resource === "genres"
                  ? "name"
                  : "title",
                resource === "authors" || resource === "genres"
                  ? d.name
                  : d.title,
                "text",
                true,
              )}
              {resource === "books" && (
                <>
                  {text("description", d.description)}
                  {field("isbn", d.isbn)}
                  {field("publicationYear", d.year, "number")}
                  {field("publisher", d.publisher)}
                  {field("pageCount", d.pages, "number")}
                  {field("coverUrl", d.cover)}
                  <label className="field">
                    <span>{libraryMessages(locale).originalLanguage}</span>
                    <input
                      name="languageCode"
                      defaultValue={str(row.languageCode) || "kk"}
                      required
                      pattern="[a-z]{2,3}(-[A-Za-z0-9]{2,8})*"
                      maxLength={35}
                      list="admin-book-languages"
                    />
                    <datalist id="admin-book-languages">
                      <option value="kk" />
                      <option value="ru" />
                      <option value="en" />
                      <option value="fr" />
                      <option value="de" />
                      <option value="es" />
                      <option value="la" />
                    </datalist>
                  </label>
                  {select(
                    "visibility",
                    d.visibility,
                    [
                      ["DRAFT", d.draft],
                      ["PUBLISHED", d.published],
                      ["ARCHIVED", d.archived],
                    ],
                    "DRAFT",
                  )}
                  {select(
                    "readingAvailability",
                    d.readingAvailability,
                    [
                      ["METADATA_ONLY", d.metadataOnly],
                      ["AVAILABLE", d.readable],
                    ],
                    "METADATA_ONLY",
                  )}
                  <OrderedPicker
                    name="authorIds"
                    searchUrl="/api/admin/authors?options=1"
                    label={d.authors}
                    initial={ids(row.authorIds ?? row.authors)
                      .split(",")
                      .map((v) => v.trim())
                      .filter(Boolean)}
                    options={(authorOptions.data ?? []).map((a) => ({
                      id: a.id,
                      label: a.name,
                    }))}
                    locale={locale}
                  />
                  <fieldset className="field full">
                    <legend>{d.genres}</legend>
                    <div className="checkbox-list">
                      {genreOptions.data?.map((g) => (
                        <label key={g.id}>
                          <input
                            type="checkbox"
                            name="genreIds"
                            value={g.id}
                            defaultChecked={
                              Array.isArray(row.genreIds)
                                ? row.genreIds.includes(g.id)
                                : Array.isArray(row.genres)
                                  ? row.genres.some(
                                      (v) => (v as Row).id === g.id,
                                    )
                                  : false
                            }
                          />
                          {genreName(locale, g)}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </>
              )}
              {resource === "authors" && (
                <>
                  {text("biography", d.biography)}
                  {field("portraitUrl", d.portrait)}
                </>
              )}
              {resource === "genres" && (
                <>
                  {field("nameRu", d.russianName)}
                  {field("nameEn", d.englishName)}
                  {text("description", d.description)}
                </>
              )}
              {resource === "collections" && (
                <>
                  {text("description", d.description)}
                  {field("coverUrl", d.cover)}
                  <OrderedPicker
                    name="bookIds"
                    searchUrl="/api/admin/books?options=1&limit=100"
                    label={d.books}
                    initial={ids(row.bookIds ?? row.books)
                      .split(",")
                      .map((v) => v.trim())
                      .filter(Boolean)}
                    options={(bookOptions.data ?? []).map((b) => ({
                      id: b.id,
                      label: b.title,
                    }))}
                    locale={locale}
                  />
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      name="published"
                      defaultChecked={Boolean(row.published)}
                    />
                    {d.published}
                  </label>
                </>
              )}
            </div>
            <div className="admin-form-actions">
              <Button disabled={pending}>
                {pending ? d.saving : d.saveChanges}
              </Button>
              <Button
                variant="secondary"
                type="button"
                onClick={() => {
                  setCreating(false);
                  setEditing(null);
                }}
              >
                {d.cancel}
              </Button>
            </div>
          </form>
        )}
        {resource === "uploads" && (
          <form className="admin-form" onSubmit={submitUpload}>
            <h3 style={{ marginBottom: 20 }}>{d.upload}</h3>
            <div className="admin-form-grid">
              <label className="field">
                <span>{d.books}</span>
                <select required name="bookId" defaultValue="">
                  <option value="" disabled>
                    {d.choose}
                  </option>
                  {bookOptions.data?.map((book) => (
                    <option key={book.id} value={book.id}>
                      {book.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{d.imageKind}</span>
                <select
                  value={uploadKind}
                  onChange={(e) => setUploadKind(e.target.value)}
                >
                  <option value="book">{d.bookFile}</option>
                  <option value="cover">{d.coverImage}</option>
                </select>
              </label>
              <label className="field full">
                <span>{d.file}</span>
                <input
                  type="file"
                  name="file"
                  required
                  accept={
                    uploadKind === "cover"
                      ? ".jpg,.jpeg,.png,.webp"
                      : ".epub,.pdf"
                  }
                />
              </label>
              {uploadKind === "book" && (
                <>
                  <label className="field">
                    <span>{d.accessPolicy}</span>
                    <select name="accessPolicy">
                      <option value="AUTHENTICATED">{d.authenticated}</option>
                      <option value="ADMIN_ONLY">{d.adminOnly}</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>{d.rightsStatus}</span>
                    <select name="rightsStatus">
                      <option value="AUTHORIZED">{d.authorized}</option>
                    </select>
                  </label>
                  <label className="field full">
                    <span>{d.license}</span>
                    <textarea name="license" required minLength={10} />
                  </label>
                </>
              )}
            </div>
            <p className="small" style={{ marginBottom: 16 }}>
              {d.uploadHint}
            </p>
            <Button disabled={pending}>
              <Upload size={16} />
              {pending ? d.loading : d.upload}
            </Button>
          </form>
        )}
        {list.loading ? (
          <Loading locale={locale} />
        ) : list.error ? (
          <ErrorState locale={locale} retry={list.refresh} />
        ) : resource === "metrics" && metrics ? (
          <div className="stats-grid">
            {Object.entries(metrics).map(([key, value]) => (
              <div className="stat-card" key={key}>
                <strong>{value}</strong>
                <span>
                  {key === "books"
                    ? d.books
                    : key === "users"
                      ? d.users
                      : key === "reviews"
                        ? d.reviews
                        : key === "pendingReviews"
                          ? d.pendingReview
                          : d.filesCount}
                </span>
              </div>
            ))}
          </div>
        ) : rows.length ? (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>
                    {d.title} / {d.name}
                  </th>
                  <th>{d.status}</th>
                  <th>{d.action}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={str(r.id) || str(r.bookId) || i}>
                    <td>
                      <strong>
                        {str(
                          r.title ??
                            r.name ??
                            r.email ??
                            r.originalFilename ??
                            r.action ??
                            nestedName(r.book) ??
                            r.id,
                        )}
                      </strong>
                      {r.email && r.name ? (
                        <span className="small">{str(r.email)}</span>
                      ) : null}
                      {resource === "reviews" && (
                        <p
                          style={{
                            fontSize: 12,
                            marginTop: 7,
                            whiteSpace: "pre-line",
                          }}
                        >
                          {str(r.content)}
                        </p>
                      )}
                      <span className="small">{str(r.id ?? r.bookId)}</span>
                      {resource === "audit" && (
                        <span className="small">
                          {str(r.entity)} · {str(r.entityId)}
                        </span>
                      )}
                    </td>
                    <td>
                      {resource === "users" ? (
                        <select
                          aria-label={d.role}
                          defaultValue={str(r.role)}
                          disabled={pending || r.id === me?.user.id}
                          onChange={(e) =>
                            void run(() =>
                              mutate(`/api/admin/users/${r.id}`, "PATCH", {
                                role: e.target.value,
                              }),
                            )
                          }
                        >
                          <option value="USER">{d.userRole}</option>
                          <option value="EDITOR">{d.editor}</option>
                          <option value="ADMIN">{d.administrator}</option>
                        </select>
                      ) : resource === "reviews" ? (
                        <span className="badge">
                          {r.status === "APPROVED"
                            ? d.approved
                            : r.status === "REJECTED"
                              ? d.rejected
                              : d.pendingReview}
                        </span>
                      ) : resource === "books" ? (
                        <span className="badge">
                          {r.visibility === "PUBLISHED"
                            ? d.published
                            : r.visibility === "ARCHIVED"
                              ? d.archived
                              : d.draft}
                        </span>
                      ) : resource === "collections" ? (
                        <span className="badge">
                          {r.published ? d.published : d.draft}
                        </span>
                      ) : r.createdAt ? (
                        <time dateTime={str(r.createdAt)}>
                          {new Intl.DateTimeFormat(locale, {
                            dateStyle: "short",
                          }).format(new Date(str(r.createdAt)))}
                        </time>
                      ) : null}
                    </td>
                    <td>
                      {["books", "authors", "genres", "collections"].includes(
                        resource,
                      ) && (
                        <>
                          <Button
                            variant="ghost"
                            size="small"
                            disabled={pending}
                            onClick={() => {
                              setEditing(r);
                              setCreating(false);
                              window.scrollTo({ top: 180, behavior: "smooth" });
                            }}
                          >
                            <Pencil size={13} />
                            {d.edit}
                          </Button>
                          <Button
                            variant="ghost"
                            size="small"
                            disabled={pending}
                            onClick={() => deleteRow(r)}
                            aria-label={`${resource === "books" ? d.archive : d.remove}: ${str(r.title ?? r.name ?? r.id)}`}
                          >
                            {resource === "books" ? (
                              <Archive size={13} />
                            ) : (
                              <Trash2 size={13} />
                            )}
                          </Button>
                        </>
                      )}
                      {resource === "reviews" && (
                        <>
                          <Button
                            variant="secondary"
                            size="small"
                            disabled={pending}
                            onClick={() =>
                              void run(() =>
                                mutate(`/api/admin/reviews/${r.id}`, "PATCH", {
                                  status: "APPROVED",
                                }),
                              )
                            }
                          >
                            <Check size={13} />
                            {d.approve}
                          </Button>
                          <Button
                            variant="ghost"
                            size="small"
                            disabled={pending}
                            onClick={() =>
                              void run(() =>
                                mutate(`/api/admin/reviews/${r.id}`, "PATCH", {
                                  status: "REJECTED",
                                }),
                              )
                            }
                          >
                            {d.reject}
                          </Button>
                        </>
                      )}
                      {resource === "uploads" && (
                        <Button
                          variant="ghost"
                          size="small"
                          disabled={pending}
                          onClick={() => deleteRow(r)}
                        >
                          <Trash2 size={13} />
                          {d.remove}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          resource !== "metrics" && <EmptyState title={d.noRecords} />
        )}
        {resource === "books" &&
          list.pagination &&
          list.pagination.totalPages > 1 && (
            <nav className="import-pagination" aria-label={d.books}>
              <Button
                variant="secondary"
                size="small"
                disabled={bookPage <= 1}
                onClick={() => setBookPage((value) => value - 1)}
              >
                {d.previous}
              </Button>
              <span>
                {list.pagination.page} / {list.pagination.totalPages}
              </span>
              <Button
                variant="secondary"
                size="small"
                disabled={bookPage >= list.pagination.totalPages}
                onClick={() => setBookPage((value) => value + 1)}
              >
                {d.next}
              </Button>
            </nav>
          )}
      </div>
    </div>
  );
}
