import Link from "next/link";
import { dictionary, type Locale } from "@/i18n";
import { Button } from "./button";

export function requestedPage(value: string | string[] | undefined) {
  const number = typeof value === "string" ? Number(value) : 1;
  return Number.isSafeInteger(number) && number > 0
    ? Math.min(number, 10000)
    : 1;
}

export function ServerPagination({
  locale,
  page,
  pageSize,
  total,
  path,
}: {
  locale: Locale;
  page: number;
  pageSize: number;
  total: number;
  path: string;
}) {
  const d = dictionary(locale),
    pages = Math.ceil(total / pageSize);
  if (pages <= 1) return null;
  return (
    <nav className="pagination" aria-label={d.page}>
      {page > 1 ? (
        <Button asChild variant="secondary" size="small">
          <Link prefetch={false} href={`${path}?page=${page - 1}`}>
            {d.previous}
          </Link>
        </Button>
      ) : (
        <Button variant="secondary" size="small" disabled>
          {d.previous}
        </Button>
      )}
      <span>
        {new Intl.NumberFormat(locale).format(page)} /{" "}
        {new Intl.NumberFormat(locale).format(pages)}
      </span>
      {page < pages ? (
        <Button asChild variant="secondary" size="small">
          <Link prefetch={false} href={`${path}?page=${page + 1}`}>
            {d.next}
          </Link>
        </Button>
      ) : (
        <Button variant="secondary" size="small" disabled>
          {d.next}
        </Button>
      )}
    </nav>
  );
}
