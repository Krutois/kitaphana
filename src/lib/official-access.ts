export type OfficialAccessLink = {
  url: string;
  label: string;
  kind: "READ" | "BUY";
};

/** Only explicitly reviewed links; free access is never treated as redistribution permission. */
export function officialAccessLinks(metadata: unknown): OfficialAccessLink[] {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata))
    return [];
  const record = metadata as Record<string, unknown>;
  if (
    record.officialAccessLinksVerified !== true ||
    !Array.isArray(record.officialAccessLinks)
  )
    return [];
  return record.officialAccessLinks.slice(0, 5).flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const link = value as Record<string, unknown>;
    if (
      (link.kind !== "READ" && link.kind !== "BUY") ||
      typeof link.url !== "string" ||
      typeof link.label !== "string" ||
      !link.label.trim() ||
      link.label.length > 200 ||
      link.url.length > 2048
    )
      return [];
    try {
      const url = new URL(link.url);
      if (url.protocol !== "https:" || url.username || url.password) return [];
      return [{ url: url.href, label: link.label.trim(), kind: link.kind }];
    } catch {
      return [];
    }
  });
}
