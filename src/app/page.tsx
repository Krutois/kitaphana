import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { isLocale } from "@/i18n";
export default async function Index() {
  const saved = (await cookies()).get("locale")?.value;
  redirect(`/${saved && isLocale(saved) ? saved : "kk"}`);
}
