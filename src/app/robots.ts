import type { MetadataRoute } from "next";
import { generateSitemaps } from "./sitemap";
export const dynamic = "force-dynamic";
export default async function robots(): Promise<MetadataRoute.Robots> {
  const url = (process.env.NEXTAUTH_URL ?? "http://localhost:3000").replace(
    /\/$/,
    "",
  );
  const shards = await generateSitemaps();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/*/admin", "/*/profile", "/*/library", "/*/read/"],
    },
    sitemap: shards.map(({ id }) => `${url}/sitemap/${id}.xml`),
  };
}
