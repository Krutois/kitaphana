"use client";
import Image from "next/image";
import { useState } from "react";
import type { Book } from "../types";
import type { Locale } from "@/i18n";
const coverLabels = {
  kk: { fallback: "Типографикалық мұқаба", edition: "Кітап мұқабасы" },
  ru: { fallback: "Типографическая обложка", edition: "Обложка книги" },
  en: { fallback: "Typographic cover", edition: "Book cover" },
};
const palettes = [
  ["#4b5544", "#e8e3c7"],
  ["#3d4358", "#ede6cf"],
  ["#713c3b", "#f1d4b8"],
  ["#d7c9aa", "#2b3633"],
  ["#4c3857", "#e5cdaf"],
  ["#244e58", "#d8c6a5"],
];
export function BookCover({
  book,
  priority = false,
  locale = "kk",
}: {
  book: Pick<Book, "title" | "slug" | "coverUrl" | "authors">;
  priority?: boolean;
  locale?: Locale;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const label = coverLabels[locale];
  const coverUrl = book.coverUrl === failedUrl ? null : book.coverUrl;
  const authorNames = book.authors.map((author) => author.name).join(" · ");
  const paletteIndex =
    Array.from(book.slug).reduce(
      (checksum, character) => checksum + character.charCodeAt(0),
      0,
    ) % palettes.length;
  const [background, color] = palettes[paletteIndex];
  return (
    <div
      className="book-cover"
      data-cover-kind={coverUrl ? "image" : "typographic"}
      style={{ background, color }}
    >
      {coverUrl ? (
        <Image
          src={coverUrl}
          alt={`${label.edition}: ${book.title}`}
          fill
          sizes="(max-width:639px) 80vw, (max-width:1023px) 32vw, 340px"
          priority={priority}
          onError={() => setFailedUrl(coverUrl)}
          unoptimized={
            coverUrl.startsWith("http") || coverUrl.startsWith("/api/covers/")
          }
        />
      ) : (
        <div
          className="typographic-cover"
          role="img"
          aria-label={`${label.fallback}: ${book.title}${book.authors.length ? ` — ${authorNames}` : ""}`}
        >
          <span className="cover-series">{label.fallback}</span>
          <span className="cover-ornament" aria-hidden="true">
            ✳
          </span>
          <strong>{book.title}</strong>
          {authorNames && <span className="cover-author">{authorNames}</span>}
          <span className="cover-bottom" aria-hidden="true">
            K.
          </span>
        </div>
      )}
      <span className="book-spine" aria-hidden="true" />
    </div>
  );
}
