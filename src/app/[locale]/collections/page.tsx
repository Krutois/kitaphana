import {
  requestedPage,
  ServerPagination,
} from "@/components/ui/server-pagination";
import { notFound } from "next/navigation";
import { getCollections, getCollectionCount } from "@/lib/catalog";
import { dictionary, isLocale } from "@/i18n";
import { CollectionCards } from "@/components/books/public-sections";
import { EmptyState } from "@/components/ui/states";
import type { Collection } from "@/components/types";
export const dynamic = "force-dynamic";
export default async function Collections({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const page = requestedPage((await searchParams).page);
  const total = await getCollectionCount();
  const d = dictionary(locale),
    collections = await getCollections(page, 24);
  return (
    <div className="container page-body">
      <div className="page-heading">
        <span className="eyebrow">KITAPHANA / EDITORIAL</span>
        <h1>{d.exploreCollections}</h1>
        <p>{d.tagline}</p>
      </div>
      <p className="result-count">
        {new Intl.NumberFormat(locale).format(total)} {d.results}
      </p>
      {collections.length ? (
        <CollectionCards
          collections={JSON.parse(JSON.stringify(collections)) as Collection[]}
          locale={locale}
        />
      ) : (
        <EmptyState title={d.noCollections} />
      )}
      <ServerPagination
        locale={locale}
        page={page}
        pageSize={24}
        total={total}
        path={`/${locale}/collections`}
      />
    </div>
  );
}
