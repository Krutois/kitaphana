"use client";
import Image from "next/image";
import { useState } from "react";
import type { Locale } from "@/i18n";
export function AuthorPortrait({
  name,
  url,
  locale = "kk",
}: {
  name: string;
  url?: string | null;
  locale?: Locale;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const hasPortrait = Boolean(url && url !== failedUrl);
  return (
    <span
      className="author-initial"
      role={hasPortrait ? undefined : "img"}
      aria-label={
        hasPortrait
          ? undefined
          : `${{ kk: "Автордың әріптік белгісі", ru: "Инициал автора", en: "Author initial" }[locale]}: ${name}`
      }
    >
      {hasPortrait ? (
        <Image
          src={url!}
          width={120}
          height={120}
          alt={name}
          unoptimized={url!.startsWith("http") || url!.startsWith("/api/")}
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(url!)}
          style={{
            width: "100%",
            height: "100%",
            borderRadius: "50%",
            objectFit: "cover",
          }}
        />
      ) : (
        name.slice(0, 1)
      )}
    </span>
  );
}
