import { Reader } from "@/components/reader/reader";
import Link from "next/link";
import { getBookById } from "@/lib/catalog";
import { poetryMessages } from "@/i18n/poetry";
import { isLocale } from "@/i18n";
import type { Book } from "@/components/types";
export default async function ReaderPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; bookId: string }>;
  searchParams: Promise<{ section?: string | string[] }>;
}) {
  const { locale, bookId } = await params;
  const query = await searchParams;
  const section =
    typeof query.section === "string" &&
    /^[a-z0-9_./#%-]{1,240}$/i.test(query.section)
      ? query.section
      : undefined;
  const book =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      bookId,
    )
      ? await getBookById(bookId)
      : null;
  const membership = book?.poetryMembership as Book["poetryMembership"];
  const m = poetryMessages(isLocale(locale) ? locale : "kk");
  return (
    <>
      {membership && (
        <aside className="container" style={{ paddingBlock: 12 }}>
          <p>
            {m.legacy}{" "}
            <Link
              className="text-link"
              href={`/${locale}/books/${encodeURIComponent(membership.collectionSlug)}#poem-${membership.position}`}
            >
              {m.collection}
            </Link>
          </p>
        </aside>
      )}
      <Reader locale={locale} bookId={bookId} initialSection={section} />
    </>
  );
}
