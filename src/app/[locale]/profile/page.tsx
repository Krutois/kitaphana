import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { dictionary, isLocale } from "@/i18n";
import { Profile } from "@/components/profile/profile";
export const dynamic = "force-dynamic";
export default async function ProfilePage({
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
        <span className="eyebrow">{d.profile}</span>
        <h1>{d.profileTitle}</h1>
      </div>
      <Profile locale={locale} />
    </div>
  );
}
