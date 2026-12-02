import Link from "next/link";
import { dictionary } from "@/i18n";
export default function NotFound() {
  const d = dictionary("kk");
  return (
    <main className="container prose-page">
      <span className="eyebrow">KITAPHANA / 404</span>
      <h1>{d.notFoundTitle}</h1>
      <p>{d.notFoundText}</p>
      <Link href="/kk/catalog" className="button button-primary">
        {d.backHome}
      </Link>
    </main>
  );
}
