import {
  requestedPage,
  ServerPagination,
} from "@/components/ui/server-pagination";
import { notFound } from "next/navigation";
import { getAuthors, getAuthorCount } from "@/lib/catalog";
import { dictionary, isLocale } from "@/i18n";
import { AuthorCards } from "@/components/books/public-sections";
import type { Author } from "@/components/types";
import { EmptyState } from "@/components/ui/states";
export const dynamic = "force-dynamic";
export default async function Authors({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const page = requestedPage((await searchParams).page);
  const total = await getAuthorCount();
  const d = dictionary(locale),
    authors = await getAuthors(page, 48);
  return (
    <div className="container page-body">
      <div className="page-heading">
        <span className="eyebrow">KITAPHANA / {d.author}</span>
        <h1>{d.authors}</h1>
      </div>
      <p className="result-count">
        {new Intl.NumberFormat(locale).format(total)} {d.results}
      </p>
      {authors.length ? (
        <AuthorCards
          authors={JSON.parse(JSON.stringify(authors)) as Author[]}
          locale={locale}
        />
      ) : (
        <EmptyState title={d.empty} />
      )}
      <ServerPagination
        locale={locale}
        page={page}
        pageSize={48}
        total={total}
        path={`/${locale}/authors`}
      />
    </div>
  );
}
