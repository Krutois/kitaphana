import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { dictionary, isLocale } from "@/i18n";
import { Library } from "@/components/profile/library";
export const dynamic = "force-dynamic";
export default async function LibraryPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const user = await currentUser();
  if (!user) redirect(`/${locale}/login`);
  const d = dictionary(locale);
  return (
    <div className="container page-body">
      <div className="page-heading">
        <span className="eyebrow">{d.library}</span>
        <h1>{d.libraryTitle}</h1>
        <p>{d.libraryDesc}</p>
      </div>
      <Suspense>
        <Library locale={locale} />
      </Suspense>
    </div>
  );
}
