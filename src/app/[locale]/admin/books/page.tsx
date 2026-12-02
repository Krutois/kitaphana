import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { dictionary, isLocale } from "@/i18n";
import { libraryMessages } from "@/i18n/real-library";
import { AdminBooksWorkspace } from "@/components/admin/import-dashboard";

export const dynamic = "force-dynamic";
export default async function AdminBooksPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const user = await currentUser();
  if (!user) redirect(`/${locale}/login`);
  const d = dictionary(locale),
    m = libraryMessages(locale);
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
        <h1>{m.importManagement}</h1>
        <p>{m.importDescription}</p>
        <Link className="text-link" href={`/${locale}/admin`}>
          {d.adminTitle}
        </Link>
      </div>
      <AdminBooksWorkspace locale={locale} canImport={user.role === "ADMIN"} />
    </div>
  );
}
