"use client";
import { dictionary } from "@/i18n";
export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const d = dictionary("kk");
  return (
    <html lang="kk">
      <body
        style={{
          background: "#0b0b0f",
          color: "#f5f3f8",
          padding: 40,
          fontFamily: "Arial,sans-serif",
        }}
      >
        <h1>{d.errorTitle}</h1>
        <p>{d.connectionError}</p>
        <button onClick={reset}>{d.retry}</button>
      </body>
    </html>
  );
}
