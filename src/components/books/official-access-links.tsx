import { ArrowUpRight } from "lucide-react";
import type { Locale } from "@/i18n";
import { modernLibraryMessages } from "@/i18n/modern-library";
import type { Book } from "../types";

export function OfficialAccessLinks({
  links,
  locale,
}: {
  links: Book["officialAccessLinks"];
  locale: Locale;
}) {
  if (!links?.length) return null;
  const m = modernLibraryMessages(locale);
  return (
    <section className="official-access-links" aria-label={m.officialAccess}>
      <p className="availability-note">{m.officialAccessDescription}</p>
      <div className="hero-actions">
        {links.map((link) => (
          <a
            key={`${link.kind}:${link.url}`}
            className="button button-secondary"
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              maxWidth: "100%",
              whiteSpace: "normal",
              textAlign: "left",
            }}
          >
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
              {link.kind === "READ" ? m.readOfficial : m.buyOfficial}
              {" · "}
              {link.label}
            </span>
            <ArrowUpRight
              size={15}
              aria-hidden="true"
              style={{ flexShrink: 0 }}
            />
          </a>
        ))}
      </div>
    </section>
  );
}
