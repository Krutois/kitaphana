import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { dictionary, isLocale } from "@/i18n";
import { Admin } from "@/components/admin/admin";
import Link from "next/link";
import { libraryMessages } from "@/i18n/real-library";
export const dynamic = "force-dynamic";
export default async function AdminPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const user = await currentUser();
  if (!user) redirect(`/${locale}/login`);
  const d = dictionary(locale);
  if (!["ADMIN", "EDITOR"].includes(user.role))
    return (
      <div className="container prose-page">
        <h1>{d.forbidden}</h1>
      </div>
    );
  return (
    <div className="container page-body">
      <div className="page-heading">
        <span className="eyebrow">KITAPHANA / {d.admin}</span>
        <h1>{d.adminTitle}</h1>
        <p>{d.adminDesc}</p>
        <Link
          className="button button-secondary"
          href={`/${locale}/admin/books`}
        >
          {libraryMessages(locale).importManagement}
        </Link>
      </div>
      <Admin locale={locale} />
    </div>
  );
}
