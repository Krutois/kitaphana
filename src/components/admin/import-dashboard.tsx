"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Clock3,
  Copy,
  FileCheck2,
  RefreshCw,
  UploadCloud,
  XCircle,
} from "lucide-react";
import { dictionary, type Locale } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { scaleMessages } from "@/i18n/scale-library";
import { libraryMessages } from "@/i18n/real-library";
import { modernLibraryMessages } from "@/i18n/modern-library";
import { api, ApiError, mutate } from "../api";
import { Button } from "../ui/button";
import { Admin } from "./admin";

type Provider = "GUTENBERG" | "KAZAKH_VERIFIED" | "OPEN_LICENSED";
type Mode = "METADATA" | "APPROVED_CONTENT";
type Status =
  "PENDING" | "RUNNING" | "PAUSED" | "COMPLETED" | "PARTIAL" | "FAILED";
interface ImportJob {
  id: string;
  provider: Provider;
  mode: Mode;
  status: Status;
  requestedLimit: number;
  total: number;
  processedCount: number;
  successCount: number;
  duplicateCount: number;
  failureCount: number;
  createdAt: string;
  updatedAt: string;
  startedAt?: string | null;
  completedAt?: string | null;
  lastError?: string | null;
}
interface ImportSource {
  provider: Provider;
  available: boolean;
  metadataRecords: number;
  approvedContentRecords: number;
}
interface ImportItem {
  id: string;
  externalId: string;
  status: string;
  attempts: number;
  errorCode?: string | null;
  errorMessage?: string | null;
}
interface ImportSummary {
  total: number;
  readable: number;
  metadataOnly: number;
  storageBytes: number;
  formats: {
    format: string;
    _count: number;
    _sum: { fileSize: number | null };
  }[];
  jobStatuses: { status: string; _count: number }[];
}
interface ListResponse {
  summary?: ImportSummary;
  data: ImportJob[];
  sources: ImportSource[];
}
interface DetailResponse {
  job: ImportJob;
  items: ImportItem[];
}

const isActive = (job: ImportJob) =>
  job.status === "PENDING" || job.status === "RUNNING";

export function AdminBooksWorkspace({
  locale,
  canImport,
}: {
  locale: Locale;
  canImport: boolean;
}) {
  const d = dictionary(locale),
    m = libraryMessages(locale);
  const [tab, setTab] = useState<"books" | "import" | "history">("books");
  return (
    <>
      <div
        className="tabs import-tabs"
        role="group"
        aria-label={m.importManagement}
      >
        <button
          type="button"
          className={`tab ${tab === "books" ? "active" : ""}`}
          aria-pressed={tab === "books"}
          onClick={() => setTab("books")}
        >
          {d.books}
        </button>
        {canImport && (
          <>
            <button
              type="button"
              className={`tab ${tab === "import" ? "active" : ""}`}
              aria-pressed={tab === "import"}
              onClick={() => setTab("import")}
            >
              {m.imports}
            </button>
            <button
              type="button"
              className={`tab ${tab === "history" ? "active" : ""}`}
              aria-pressed={tab === "history"}
              onClick={() => setTab("history")}
            >
              {m.importHistory}
            </button>
          </>
        )}
      </div>
      {tab === "books" ? (
        <Admin locale={locale} initialResource="books" />
      ) : (
        <ImportDashboard locale={locale} historyOnly={tab === "history"} />
      )}
    </>
  );
}

function ImportDashboard({
  locale,
  historyOnly,
}: {
  locale: Locale;
  historyOnly: boolean;
}) {
  const d = dictionary(locale),
    m = libraryMessages(locale);
  const [state, setState] = useState<{
    jobs: ImportJob[];
    sources: ImportSource[];
    summary?: ImportSummary;
    loaded: boolean;
    error: string;
  }>({ jobs: [], sources: [], loaded: false, error: "" });
  const [provider, setProvider] = useState<Provider>("GUTENBERG");
  const [mode, setMode] = useState<Mode>("METADATA");
  const [limit, setLimit] = useState(25);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState("");
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/admin/imports", {
          signal: controller.signal,
          cache: "no-store",
        });
        const result = (await response.json()) as ListResponse & {
          error?: { code?: string };
        };
        if (!response.ok)
          throw new ApiError(
            response.status,
            result.error?.code ?? "REQUEST_FAILED",
            "Import request failed",
          );
        if (!active) return;
        setState({
          jobs: result.data,
          sources: result.sources,
          summary: result.summary,
          loaded: true,
          error: "",
        });
        if (result.data.some(isActive))
          timer = setTimeout(() => {
            void load();
          }, 2500);
      } catch (failure) {
        if (!active || controller.signal.aborted) return;
        setState((previous) => ({
          ...previous,
          loaded: true,
          error: errorMessage(
            locale,
            failure instanceof ApiError ? failure.code : undefined,
          ),
        }));
      }
    }
    void load();
    return () => {
      active = false;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [locale, revision]);
  const source = state.sources.find((item) => item.provider === provider);
  const eligible = source
    ? mode === "METADATA"
      ? source.metadataRecords
      : source.approvedContentRecords
    : 0;
  const currentId = selectedId ?? state.jobs[0]?.id ?? null;
  const providerName = (value: Provider) =>
    value === "GUTENBERG"
      ? m.gutenberg
      : value === "KAZAKH_VERIFIED"
        ? m.kazakhVerified
        : modernLibraryMessages(locale).openLicensed;
  const statusName = (value: Status) =>
    ({
      PENDING: m.pending,
      RUNNING: m.running,
      PAUSED: scaleMessages(locale).paused,
      COMPLETED: m.completed,
      PARTIAL: m.partial,
      FAILED: m.failed,
    })[value];
  async function start(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setFormError("");
    try {
      const result = await mutate<ImportJob>("/api/admin/imports", "POST", {
        provider,
        mode,
        limit,
      });
      setSelectedId(result.data.id);
      refresh();
    } catch (failure) {
      setFormError(importError(locale, failure));
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="import-dashboard">
      {state.summary && (
        <ImportSummaryPanel summary={state.summary} locale={locale} />
      )}
      {!historyOnly && (
        <section
          className="import-create-panel"
          aria-labelledby="import-create-title"
        >
          <div className="source-panel-heading">
            <UploadCloud size={21} />
            <h2 id="import-create-title">{m.imports}</h2>
          </div>
          <p>{m.importDescription}</p>
          <form className="import-create-form" onSubmit={start}>
            <label className="field">
              <span>{m.provider}</span>
              <select
                value={provider}
                onChange={(event) =>
                  setProvider(event.target.value as Provider)
                }
                disabled={pending}
              >
                <option value="GUTENBERG">{m.gutenberg}</option>
                <option value="KAZAKH_VERIFIED">{m.kazakhVerified}</option>
                <option value="OPEN_LICENSED">
                  {modernLibraryMessages(locale).openLicensed}
                </option>
              </select>
            </label>
            <label className="field">
              <span>{m.mode}</span>
              <select
                value={mode}
                onChange={(event) => setMode(event.target.value as Mode)}
                disabled={pending}
              >
                <option value="METADATA">{m.metadataMode}</option>
                <option value="APPROVED_CONTENT">{m.contentMode}</option>
              </select>
            </label>
            <label className="field">
              <span>{m.limit}</span>
              <input
                type="number"
                min="1"
                max="1000"
                required
                value={limit}
                onChange={(event) => setLimit(Number(event.target.value))}
                disabled={pending}
              />
            </label>
            <Button
              type="submit"
              disabled={
                pending ||
                !state.loaded ||
                !source?.available ||
                !eligible ||
                !Number.isInteger(limit) ||
                limit < 1 ||
                limit > 1000
              }
            >
              {pending ? m.starting : m.start}
            </Button>
          </form>
          <div className="import-source-summary">
            <span>
              {m.availableRecords}:{" "}
              <strong>{source?.metadataRecords ?? "—"}</strong>
            </span>
            <span>
              {m.approvedFiles}:{" "}
              <strong>{source?.approvedContentRecords ?? "—"}</strong>
            </span>
          </div>
          <p className="import-help">{m.sourceHint}</p>
          {state.loaded && (!source?.available || !eligible) && (
            <p className="inline-message">{m.emptySource}</p>
          )}
          {formError && (
            <p className="inline-message error" role="alert">
              {formError}
            </p>
          )}
        </section>
      )}
      <section
        className="import-history-panel"
        aria-labelledby="import-history-title"
      >
        <div className="import-panel-heading">
          <h2 id="import-history-title">{m.importHistory}</h2>
          <Button
            variant="ghost"
            size="icon"
            aria-label={d.retry}
            onClick={refresh}
          >
            <RefreshCw size={17} />
          </Button>
        </div>
        {!state.loaded && <p role="status">{d.loading}</p>}
        {state.error && (
          <p className="inline-message error" role="alert">
            {state.error}{" "}
            <button type="button" onClick={refresh}>
              {d.retry}
            </button>
          </p>
        )}
        {state.loaded && !state.error && !state.jobs.length && (
          <p className="import-help">{m.noJobs}</p>
        )}
        <div className="import-history-list">
          {state.jobs.map((job) => (
            <button
              type="button"
              className={`import-history-item ${currentId === job.id ? "selected" : ""}`}
              key={job.id}
              aria-pressed={currentId === job.id}
              onClick={() => setSelectedId(job.id)}
            >
              <span>
                <strong>{providerName(job.provider)}</strong>
                <span className="import-small">
                  {job.mode === "METADATA" ? m.metadataMode : m.contentMode}
                </span>
                <time dateTime={job.createdAt}>
                  {formatDate(locale, job.createdAt)}
                </time>
              </span>
              <span
                className={`import-status status-${job.status.toLowerCase()}`}
              >
                {statusName(job.status)}
              </span>
              <span className="import-count-summary">
                <span>
                  {m.succeeded}: {job.successCount}
                </span>
                <span>
                  {m.duplicates}: {job.duplicateCount}
                </span>
                <span>
                  {m.failures}: {job.failureCount}
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>
      {currentId && (
        <ImportJobDetails
          key={currentId}
          id={currentId}
          locale={locale}
          revision={revision}
          onChanged={refresh}
        />
      )}
    </div>
  );
}

function ImportJobDetails({
  id,
  locale,
  revision,
  onChanged,
}: {
  id: string;
  locale: Locale;
  revision: number;
  onChanged: () => void;
}) {
  const d = dictionary(locale),
    m = libraryMessages(locale);
  const [result, setResult] = useState<{
    data: DetailResponse;
    totalPages: number;
  } | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [reload, setReload] = useState(0);
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await api<DetailResponse>(
          `/api/admin/imports/${id}?status=FAILED&page=${page}&pageSize=25`,
          { signal: controller.signal, cache: "no-store" },
        );
        if (!active) return;
        setResult({
          data: response.data,
          totalPages: response.pagination?.totalPages ?? 0,
        });
        setError("");
        if (isActive(response.data.job))
          timer = setTimeout(() => {
            void load();
          }, 2500);
      } catch (failure) {
        if (active && !controller.signal.aborted)
          setError(importError(locale, failure));
      }
    }
    void load();
    return () => {
      active = false;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [id, locale, page, revision, reload]);
  async function retry() {
    setPending(true);
    setError("");
    try {
      await mutate(`/api/admin/imports/${id}/retry`, "POST", {});
      setPage(1);
      setReload((value) => value + 1);
      onChanged();
    } catch (failure) {
      setError(importError(locale, failure));
    } finally {
      setPending(false);
    }
  }
  async function control(action: "PAUSE" | "RESUME") {
    setPending(true);
    setError("");
    setFeedback("");
    try {
      const response = await mutate<ImportJob>(
        `/api/admin/imports/${id}`,
        "POST",
        { action },
      );
      setResult((previous) =>
        previous
          ? { ...previous, data: { ...previous.data, job: response.data } }
          : previous,
      );
      setFeedback(
        response.data.status === "PAUSED"
          ? scaleMessages(locale).paused
          : response.data.status === "RUNNING"
            ? m.running
            : m.pending,
      );
      setReload((value) => value + 1);
      onChanged();
    } catch (failure) {
      setError(importError(locale, failure));
    } finally {
      setPending(false);
    }
  }
  const job = result?.data.job;
  const status = job
    ? {
        PENDING: m.pending,
        RUNNING: m.running,
        PAUSED: scaleMessages(locale).paused,
        COMPLETED: m.completed,
        PARTIAL: m.partial,
        FAILED: m.failed,
      }[job.status]
    : "";
  return (
    <section className="import-job-panel" aria-labelledby="import-detail-title">
      <div className="import-panel-heading">
        <h2 id="import-detail-title">{m.details}</h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label={d.retry}
          onClick={() => setReload((value) => value + 1)}
        >
          <RefreshCw size={17} />
        </Button>
      </div>
      {error && (
        <p role="alert" className="inline-message error">
          {error}
        </p>
      )}
      {!job && !error && <p role="status">{d.loading}</p>}
      {job && (
        <>
          <p className="import-job-id">
            {m.jobId}: <span>{job.id}</span>
          </p>
          <p
            role="status"
            className={`import-status status-${job.status.toLowerCase()}`}
          >
            {status}
          </p>
          {(isActive(job) || job.status === "PAUSED") && (
            <Button
              variant="secondary"
              size="small"
              disabled={pending}
              onClick={() =>
                void control(job.status === "PAUSED" ? "RESUME" : "PAUSE")
              }
            >
              {pending
                ? d.loading
                : job.status === "PAUSED"
                  ? scaleMessages(locale).resume
                  : scaleMessages(locale).pause}
            </Button>
          )}
          {feedback && (
            <p className="import-help" role="status">
              {feedback}
            </p>
          )}
          <label className="import-progress">
            <span>
              {m.processed}: {job.processedCount} / {job.total}
            </span>
            <progress
              value={job.processedCount}
              max={Math.max(job.total, 1)}
              aria-label={m.processed}
            />
          </label>
          <div className="import-metrics">
            {[
              { icon: FileCheck2, label: m.succeeded, value: job.successCount },
              { icon: Copy, label: m.duplicates, value: job.duplicateCount },
              { icon: XCircle, label: m.failures, value: job.failureCount },
            ].map(({ icon: Icon, label, value }) => (
              <div key={label}>
                <Icon size={18} />
                <span>{label}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          {job.status === "PENDING" && (
            <div>
              <p className="import-help">
                <Clock3 size={15} />
                {m.waitingWorker}
              </p>
              <p className="import-help">
                {m.workerCommand}: <code>npm run import:worker</code>
              </p>
            </div>
          )}
          {job.status === "RUNNING" && (
            <p className="import-help">{m.runningHint}</p>
          )}
          <dl className="import-dates">
            <div>
              <dt>{m.created}</dt>
              <dd>{formatDate(locale, job.createdAt)}</dd>
            </div>
            <div>
              <dt>{m.updated}</dt>
              <dd>{formatDate(locale, job.updatedAt)}</dd>
            </div>
            {job.startedAt && (
              <div>
                <dt>{m.started}</dt>
                <dd>{formatDate(locale, job.startedAt)}</dd>
              </div>
            )}
            {job.completedAt && (
              <div>
                <dt>{m.finished}</dt>
                <dd>{formatDate(locale, job.completedAt)}</dd>
              </div>
            )}
          </dl>
          {job.lastError && (
            <p className="inline-message error">
              {m.lastError}: {job.lastError}
            </p>
          )}
          <div className="import-panel-heading">
            <h3>{m.errors}</h3>
            {job.failureCount > 0 &&
              ["PARTIAL", "FAILED"].includes(job.status) && (
                <Button
                  variant="secondary"
                  size="small"
                  onClick={() => void retry()}
                  disabled={pending}
                >
                  {pending ? m.retrying : m.retryFailed}
                </Button>
              )}
          </div>
          {!result?.data.items.length ? (
            <p className="import-help">{m.noErrors}</p>
          ) : (
            <ul className="import-errors">
              {result.data.items.map((item) => (
                <li key={item.id}>
                  <strong>
                    {m.sourceId}: {item.externalId}
                  </strong>
                  <span>
                    {m.errorCode}: {item.errorCode}
                  </span>
                  <span>
                    {m.attempts}: {item.attempts}
                  </span>
                  <p>{item.errorMessage}</p>
                </li>
              ))}
            </ul>
          )}
          {result && result.totalPages > 1 && (
            <nav className="import-pagination" aria-label={m.errors}>
              <Button
                variant="secondary"
                size="small"
                disabled={page === 1}
                onClick={() => setPage((value) => value - 1)}
              >
                {d.previous}
              </Button>
              <span>
                {page} / {result.totalPages}
              </span>
              <Button
                variant="secondary"
                size="small"
                disabled={page >= result.totalPages}
                onClick={() => setPage((value) => value + 1)}
              >
                {d.next}
              </Button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
function formatDate(locale: Locale, value: string) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
function importError(locale: Locale, failure: unknown) {
  const m = libraryMessages(locale);
  if (
    failure instanceof ApiError &&
    ["SOURCE_UNAVAILABLE", "EMPTY_IMPORT"].includes(failure.code)
  )
    return m.emptySource;
  return errorMessage(
    locale,
    failure instanceof ApiError ? failure.code : undefined,
  );
}

function ImportSummaryPanel({
  summary,
  locale,
}: {
  summary: ImportSummary;
  locale: Locale;
}) {
  const m = scaleMessages(locale),
    number = new Intl.NumberFormat(locale);
  const labels: Record<string, string> = {
    PENDING: libraryMessages(locale).pending,
    RUNNING: libraryMessages(locale).running,
    COMPLETED: libraryMessages(locale).completed,
    PARTIAL: libraryMessages(locale).partial,
    FAILED: libraryMessages(locale).failed,
    PAUSED: m.paused,
    CANCELLED: libraryMessages(locale).cancelled,
  };
  return (
    <section className="import-create-panel" aria-label={m.total}>
      <div className="import-metrics import-catalog-metrics">
        {[
          [m.total, number.format(summary.total)],
          [m.readable, number.format(summary.readable)],
          [m.metadata, number.format(summary.metadataOnly)],
          [
            m.storage,
            `${number.format(summary.storageBytes / (1024 * 1024))} MiB`,
          ],
        ].map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <dl className="import-dates">
        {summary.formats.map((file) => (
          <div key={file.format}>
            <dt>{file.format}</dt>
            <dd>
              {number.format(file._count)} {"\u00b7"}{" "}
              {number.format((file._sum.fileSize ?? 0) / (1024 * 1024))} MiB
            </dd>
          </div>
        ))}
        <div>
          <dt>{m.jobs}</dt>
          <dd>
            {summary.jobStatuses
              .map(
                (job) =>
                  `${labels[job.status] ?? job.status}: ${number.format(job._count)}`,
              )
              .join(" \u00b7 ") || "\u2014"}
          </dd>
        </div>
      </dl>
    </section>
  );
}
