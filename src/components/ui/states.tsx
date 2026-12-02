"use client";
import { BookOpen, RefreshCw } from "lucide-react";
import type { Locale } from "@/i18n";
import { dictionary } from "@/i18n";
import { Button } from "./button";
export function Loading({ locale }: { locale: Locale }) {
  const d = dictionary(locale);
  return (
    <div className="loading-state" role="status">
      <div className="skeleton-grid">
        {Array.from({ length: 6 }, (_, i) => (
          <div className="skeleton-book" key={i} />
        ))}
      </div>
      <span className="sr-only">{d.loading}</span>
    </div>
  );
}
export function ErrorState({
  locale,
  retry,
}: {
  locale: Locale;
  retry?: () => void;
}) {
  const d = dictionary(locale);
  return (
    <div className="empty-state" role="alert">
      <RefreshCw size={28} />
      <h2>{d.error}</h2>
      <p>{d.connectionError}</p>
      {retry && (
        <Button variant="secondary" onClick={retry}>
          {d.retry}
        </Button>
      )}
    </div>
  );
}
export function EmptyState({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      <BookOpen size={32} />
      <h2>{title}</h2>
      {description && <p>{description}</p>}
      {children}
    </div>
  );
}
