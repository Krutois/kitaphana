import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getBooks, getGenres, getCatalogLanguages } from "@/lib/catalog";
import { dictionary, isLocale } from "@/i18n";
import { Catalog } from "@/components/catalog/catalog";
import type { Book, Genre, ApiResult } from "@/components/types";
import { catalogShelf, fullBookMessages } from "@/i18n/full-books";
export const dynamic = "force-dynamic";
export default async function CatalogPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const d = dictionary(locale),
    query = await searchParams;
  const clean = Object.fromEntries(
    Object.entries(query).map(([k, v]) => [
      k,
      typeof v === "string" ? v : undefined,
    ]),
  );
  const shelf = catalogShelf(clean.shelf);
  clean.shelf = shelf;
  if (shelf === "reading") clean.availability = "AVAILABLE";
  const m = fullBookMessages(locale);
  const languages = await getCatalogLanguages(shelf);
  if (clean.language && !languages.includes(clean.language)) {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(clean)) {
      if (value !== undefined && key !== "language" && key !== "page")
        next.set(key, value);
    }
    redirect(`/${locale}/catalog?${next}`);
  }
  const [result, genres] = await Promise.all([getBooks(clean), getGenres()]);
  return (
    <div className="container page-body">
      <div className="page-heading">
        <span className="eyebrow">KITAPHANA / {d.editorial}</span>
        <h1 style={{ overflowWrap: "anywhere" }}>{m[shelf]}</h1>
        <p>{m[`${shelf}Description`]}</p>
      </div>
      <Suspense>
        <Catalog
          locale={locale}
          result={JSON.parse(JSON.stringify(result)) as ApiResult<Book[]>}
          genres={JSON.parse(JSON.stringify(genres)) as Genre[]}
          languages={languages}
        />
      </Suspense>
    </div>
  );
}
