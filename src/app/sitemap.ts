import type { MetadataRoute } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { locales } from "@/i18n";
export const dynamic = "force-dynamic";
const shardSize = 5000;
export async function generateSitemaps() {
  const [books, authors, collections] = await Promise.all([
    db.book.count({ where: { visibility: "PUBLISHED" } }),
    db.author.count(),
    db.collection.count({ where: { published: true } }),
  ]);
  return [
    { id: "static" },
    ...(
      [
        ["books", books],
        ["authors", authors],
        ["collections", collections],
      ] as const
    ).flatMap(([kind, count]) =>
      Array.from({ length: Math.ceil(count / shardSize) }, (_, index) => ({
        id: `${kind}-${index}`,
      })),
    ),
  ];
}
export default async function sitemap({
  id,
}: {
  id: Promise<string>;
}): Promise<MetadataRoute.Sitemap> {
  const shard = await id;
  const url = (process.env.NEXTAUTH_URL ?? "http://localhost:3000").replace(
    /\/$/,
    "",
  );
  let paths: string[];
  if (shard === "static") {
    paths = [
      "",
      "/catalog",
      "/collections",
      "/authors",
      "/about",
      "/contact",
      "/privacy",
      "/terms",
    ];
  } else {
    const match = /^(books|authors|collections)-(0|[1-9]\d*)$/.exec(shard);
    if (!match) notFound();
    const skip = Number(match[2]) * shardSize;
    if (!Number.isSafeInteger(skip) || skip > 2147483647) notFound();
    const page = {
      select: { slug: true },
      orderBy: { id: "asc" as const },
      skip,
      take: shardSize,
    };
    const kind = match[1];
    const rows =
      kind === "books"
        ? await db.book.findMany({
            ...page,
            where: { visibility: "PUBLISHED" },
          })
        : kind === "authors"
          ? await db.author.findMany(page)
          : await db.collection.findMany({
              ...page,
              where: { published: true },
            });
    if (!rows.length) notFound();
    paths = rows.map(({ slug }) => `/${kind}/${encodeURIComponent(slug)}`);
  }
  return locales.flatMap((locale) =>
    paths.map((path) => ({
      url: `${url}/${locale}${path}`,
      changeFrequency: "weekly" as const,
      priority: path === "" ? 1 : 0.7,
    })),
  );
}
