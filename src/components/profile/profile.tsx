"use client";
import Link from "next/link";
import Image from "next/image";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, ArrowUpRight, Check } from "lucide-react";
import { dictionary, locales, type Locale } from "@/i18n";
import { useSession } from "../layout/session";
import { mutate, ApiError } from "../api";
import { accountMessages, errorMessage } from "@/i18n/errors";
import { savePreference } from "../storage";
import { Button } from "../ui/button";
import { Loading, ErrorState } from "../ui/states";
import { canReadBook } from "../types";
export function Profile({ locale }: { locale: Locale }) {
  const d = dictionary(locale),
    { me, loading, error: sessionError, refresh } = useSession(),
    router = useRouter();
  const [pending, setPending] = useState(false),
    [message, setMessage] = useState(""),
    [failed, setFailed] = useState(false);
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    const preferredLocale = String(values.get("preferredLocale"));
    const theme = String(values.get("theme"));
    setPending(true);
    setFailed(false);
    try {
      await mutate("/api/me", "PATCH", {
        name: values.get("name"),
        preferredLocale,
        theme: values.get("theme"),
        readingGoal: Number(values.get("readingGoal")),
        image: values.get("image") || null,
      });
      savePreference("kitaphana-theme", theme);
      document.cookie = `kitaphana-theme=${theme};path=/;max-age=31536000;SameSite=Lax`;
      document.documentElement.dataset.theme =
        theme === "system"
          ? matchMedia("(prefers-color-scheme:light)").matches
            ? "light"
            : "dark"
          : theme;
      document.cookie = `locale=${preferredLocale};path=/;max-age=31536000;SameSite=Lax`;
      refresh();
      setMessage(d.saved);
      if (preferredLocale !== locale)
        router.push(`/${preferredLocale}/profile`);
    } catch (e) {
      setMessage(
        errorMessage(locale, e instanceof ApiError ? e.code : undefined),
      );
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  async function logout() {
    setPending(true);
    try {
      await mutate("/api/auth/logout", "POST", {});
      refresh();
      router.push(`/${locale}`);
      router.refresh();
    } catch (e) {
      setMessage(
        errorMessage(locale, e instanceof ApiError ? e.code : undefined),
      );
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  if (loading) return <Loading locale={locale} />;
  if (!me)
    return (
      <>
        <ErrorState locale={locale} retry={refresh} />
        {!sessionError && (
          <Link className="button button-primary" href={`/${locale}/login`}>
            {d.login}
          </Link>
        )}
      </>
    );
  return (
    <>
      <div className="profile-heading">
        <span className="avatar-link">
          {me.user.image ? (
            <Image
              src={me.user.image}
              width={65}
              height={65}
              alt={d.avatar}
              unoptimized
              referrerPolicy="no-referrer"
              style={{ borderRadius: "50%", objectFit: "cover" }}
            />
          ) : (
            me.user.name.slice(0, 1).toUpperCase()
          )}
        </span>
        <div>
          <h2>{me.user.name}</h2>
          <p>{me.user.email}</p>
        </div>
      </div>
      <div className="stats-grid">
        {[
          { value: me.statistics.completed, label: d.completedBooks },
          { value: me.statistics.reading, label: d.readingBooks },
          { value: me.statistics.favorites, label: d.favoriteBooks },
        ].map((item) => (
          <div className="stat-card" key={item.label}>
            <strong>{item.value}</strong>
            <span>{item.label}</span>
          </div>
        ))}
      </div>
      <div className="profile-layout">
        <section className="form-panel">
          <h2 style={{ fontSize: 23, marginBottom: 25 }}>{d.account}</h2>
          <form className="profile-form" onSubmit={save}>
            <label className="field">
              <span>{d.name}</span>
              <input
                name="name"
                defaultValue={me.user.name}
                required
                minLength={2}
                maxLength={80}
                autoComplete="name"
              />
            </label>
            <label className="field">
              <span>{d.email}</span>
              <input value={me.user.email} disabled type="email" />
            </label>
            <label className="field">
              <span>{accountMessages(locale).avatarUrl}</span>
              <input
                name="image"
                type="url"
                pattern="https://.*"
                maxLength={2048}
                defaultValue={me.user.image ?? ""}
              />
              <span className="small">
                {accountMessages(locale).avatarHint}
              </span>
            </label>
            <label className="field">
              <span>{d.language}</span>
              <select
                name="preferredLocale"
                defaultValue={me.user.preferredLocale}
              >
                {locales.map((l) => (
                  <option key={l} value={l}>
                    {l === "kk"
                      ? "Қазақша"
                      : l === "ru"
                        ? "Русский"
                        : "English"}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{d.theme}</span>
              <select name="theme" defaultValue={me.user.theme || "dark"}>
                <option value="dark">{d.dark}</option>
                <option value="light">{d.light}</option>
                <option value="system">{d.system}</option>
              </select>
            </label>
            <label className="field">
              <span>{d.goal}</span>
              <input
                type="number"
                name="readingGoal"
                defaultValue={me.user.readingGoal ?? 12}
                min={1}
                max={1000}
                required
              />
            </label>
            <Button disabled={pending}>
              <Check size={16} />
              {pending ? d.saving : d.saveChanges}
            </Button>
            {message && (
              <p
                role="status"
                className={`inline-message ${failed ? "error" : "success"}`}
              >
                {message}
              </p>
            )}
          </form>
          <div
            style={{
              display: "flex",
              gap: 15,
              flexWrap: "wrap",
              marginTop: 25,
              paddingTop: 20,
              borderTop: "1px solid var(--border)",
            }}
          >
            <Button
              variant="ghost"
              size="small"
              onClick={logout}
              disabled={pending}
            >
              <LogOut size={15} />
              {d.logout}
            </Button>
            {["ADMIN", "EDITOR"].includes(me.user.role) && (
              <Link
                className="button button-secondary button-small"
                href={`/${locale}/admin`}
              >
                {d.admin}
                <ArrowUpRight size={15} />
              </Link>
            )}
          </div>
        </section>
        <section>
          <h2 style={{ fontSize: 23, marginBottom: 20 }}>{d.readingHistory}</h2>
          {me.history.length ? (
            <div className="history-list">
              {me.history.map((item) => (
                <Link
                  className="history-item"
                  key={item.id}
                  href={
                    canReadBook(item.book)
                      ? `/${locale}/read/${item.bookId}`
                      : `/${locale}/books/${item.book.slug}`
                  }
                >
                  <div>
                    <h3>{item.book.title}</h3>
                    <p>
                      {new Intl.DateTimeFormat(locale).format(
                        new Date(item.lastReadAt),
                      )}
                    </p>
                  </div>
                  <span>{Math.round(item.progressPercent)}%</span>
                </Link>
              ))}
            </div>
          ) : (
            <p style={{ fontSize: 13 }}>{d.noHistory}</p>
          )}
        </section>
      </div>
    </>
  );
}
