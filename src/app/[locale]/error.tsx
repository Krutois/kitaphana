"use client";
import { usePathname } from "next/navigation";
import { dictionary, isLocale } from "@/i18n";
export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const value = usePathname().split("/")[1],
    d = dictionary(isLocale(value) ? value : "kk");
  return (
    <div className="container prose-page">
      <h1>{d.errorTitle}</h1>
      <p>{d.connectionError}</p>
      <button className="button button-primary" onClick={reset}>
        {d.retry}
      </button>
    </div>
  );
}
