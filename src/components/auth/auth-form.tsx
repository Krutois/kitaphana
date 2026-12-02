"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { dictionary, type Locale } from "@/i18n";
import { mutate, ApiError } from "../api";
import { accountMessages, errorMessage } from "@/i18n/errors";
import { Button } from "../ui/button";
import { useSession } from "../layout/session";
type Mode =
  "login" | "register" | "forgot-password" | "reset-password" | "verify-email";
export function AuthForm({
  locale,
  mode,
  token,
}: {
  locale: Locale;
  mode: Mode;
  token?: string;
}) {
  const d = dictionary(locale),
    router = useRouter(),
    { refresh } = useSession();
  const a = accountMessages(locale);
  const [email, setEmail] = useState(""),
    [verification, setVerification] = useState(false);
  const [pending, setPending] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState(false);
  const title =
    mode === "login"
      ? d.signInTitle
      : mode === "register"
        ? d.registerTitle
        : mode === "forgot-password"
          ? d.forgotTitle
          : mode === "verify-email"
            ? d.verificationTitle
            : d.resetTitle;
  const text =
    mode === "login"
      ? d.signInText
      : mode === "register"
        ? d.registerText
        : mode === "forgot-password"
          ? d.forgotText
          : d.tagline;
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(false);
    setMessage("");
    const values = new FormData(event.currentTarget);
    const body = Object.fromEntries(values.entries());
    if (token) body.token = token;
    try {
      const result = await mutate<{
        user?: { preferredLocale?: string };
        verificationRequired?: boolean;
        verificationDelivery?: "sent" | "failed";
      }>(`/api/auth/${mode}`, "POST", body);
      if (mode === "login") {
        if (!(await refresh()))
          throw new ApiError(0, "NETWORK_ERROR", "Unable to load the session");
        router.replace(`/${locale}/library`);
        router.refresh();
        return;
      }
      setVerification(Boolean(result.data.verificationRequired));
      const deliveryFailed = result.data.verificationDelivery === "failed";
      setError(deliveryFailed);
      setMessage(
        mode === "register"
          ? deliveryFailed
            ? a.verificationDeliveryFailed
            : result.data.verificationRequired
              ? a.verificationSent
              : d.accountCreated
          : mode === "forgot-password"
            ? d.resetSent
            : mode === "verify-email"
              ? d.verified
              : d.passwordChanged,
      );
    } catch (e) {
      setError(true);
      setMessage(
        errorMessage(locale, e instanceof ApiError ? e.code : undefined),
      );
      if (e instanceof ApiError && e.code === "EMAIL_UNVERIFIED")
        setVerification(true);
    } finally {
      setPending(false);
    }
  }
  const recovery = mode === "reset-password" || mode === "verify-email";
  return (
    <div className="container auth-page">
      <section className="auth-editorial">
        <span className="eyebrow">KITAPHANA / {d.footerLabel}</span>
        <h1>{title}</h1>
        <p>{text}</p>
        <div className="auth-ornament" aria-hidden="true">
          ❧
        </div>
      </section>
      <div className="auth-form form-panel">
        <h2>
          {mode === "login"
            ? d.login
            : mode === "register"
              ? d.register
              : mode === "forgot-password"
                ? d.forgotPassword
                : mode === "verify-email"
                  ? d.verificationTitle
                  : d.resetPassword}
        </h2>
        {recovery && !token ? (
          <p role="alert" className="inline-message error">
            {d.tokenMissing}
          </p>
        ) : (
          <form noValidate onSubmit={submit}>
            {mode === "register" && (
              <label className="field">
                <span>{d.name}</span>
                <input
                  name="name"
                  autoComplete="name"
                  required
                  minLength={2}
                  maxLength={80}
                />
              </label>
            )}
            {!recovery && (
              <label className="field">
                <span>{d.email}</span>
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            )}
            {mode !== "forgot-password" && mode !== "verify-email" && (
              <label className="field">
                <span>
                  {mode === "reset-password" ? d.newPassword : d.password}
                </span>
                <input
                  name="password"
                  type="password"
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                  required
                  minLength={mode === "login" ? 1 : 12}
                  maxLength={72}
                  aria-describedby={
                    mode === "login" ? undefined : "password-hint"
                  }
                />
                {mode !== "login" && (
                  <span id="password-hint" className="field-hint">
                    {d.passwordHint}
                  </span>
                )}
              </label>
            )}
            <Button disabled={pending} type="submit">
              {pending
                ? d.loading
                : mode === "forgot-password"
                  ? d.sendReset
                  : mode === "reset-password"
                    ? d.resetPassword
                    : mode === "verify-email"
                      ? d.submit
                      : mode === "register"
                        ? d.register
                        : d.login}
              <ArrowRight size={16} />
            </Button>
            {message && (
              <p
                role={error ? "alert" : "status"}
                className={`inline-message ${error ? "error" : "success"}`}
              >
                {message}
              </p>
            )}
          </form>
        )}
        <>
          {verification && (
            <Button
              variant="secondary"
              type="button"
              disabled={pending || !email}
              style={{ marginTop: 16, width: "100%" }}
              onClick={async () => {
                setPending(true);
                try {
                  await mutate("/api/auth/resend-verification", "POST", {
                    email,
                  });
                  setError(false);
                  setMessage(a.resendSent);
                } catch (e) {
                  setError(true);
                  setMessage(
                    errorMessage(
                      locale,
                      e instanceof ApiError ? e.code : undefined,
                    ),
                  );
                } finally {
                  setPending(false);
                }
              }}
            >
              {a.resend}
            </Button>
          )}
        </>
        <div className="auth-links">
          {mode === "login" ? (
            <>
              <Link href={`/${locale}/forgot-password`}>
                {d.forgotPassword}
              </Link>
              <Link href={`/${locale}/register`}>{d.register}</Link>
            </>
          ) : (
            <Link href={`/${locale}/login`}>
              {d.haveAccount} {d.login}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
