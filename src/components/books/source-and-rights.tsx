import { ExternalLink, ShieldCheck } from "lucide-react";
import type { Locale } from "@/i18n";
import {
  bookLanguage,
  libraryMessages,
  safeSourceUrl,
} from "@/i18n/real-library";
import type { Book } from "../types";

export function SourceAndRights({
  book,
  locale,
}: {
  book: Book;
  locale: Locale;
}) {
  const m = libraryMessages(locale);
  const rightsRecords = book.rights?.filter(
    (rights, index, records) =>
      records.findIndex(
        (record) =>
          record.status === rights.status &&
          record.license === rights.license &&
          record.jurisdiction === rights.jurisdiction &&
          record.licenseUrl === rights.licenseUrl &&
          record.evidenceUrl === rights.evidenceUrl &&
          record.notes === rights.notes,
      ) === index,
  );
  return (
    <section
      className="source-rights-panel"
      aria-labelledby={`source-${book.id}`}
    >
      <div className="source-panel-heading">
        <ShieldCheck size={20} />
        <h2 id={`source-${book.id}`}>{m.sourceAndRights}</h2>
      </div>
      <p className="source-language">
        {
          {
            kk: "Басылым тілі",
            ru: "Язык издания",
            en: "Edition language",
          }[locale]
        }
        : <strong>{bookLanguage(locale, book.languageCode)}</strong>
      </p>
      {book.sources?.length ? (
        <div className="source-records">
          {book.sources.map((source) => {
            const url = safeSourceUrl(source.sourceUrl);
            return (
              <div
                className="source-record"
                key={`${source.provider}-${source.externalId}`}
              >
                <span className="eyebrow">{m.source}</span>
                {url ? (
                  <a
                    className="text-link"
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {source.sourceLabel ??
                      (source.provider === "GUTENBERG"
                        ? m.gutenberg
                        : source.provider === "KAZAKH_VERIFIED"
                          ? m.kazakhVerified
                          : source.provider)}
                    <ExternalLink size={13} />
                  </a>
                ) : (
                  <strong>{source.provider}</strong>
                )}
                <p>
                  {m.sourceId}: <span>{source.externalId}</span>
                </p>
                {source.metadataLicense && <p>{source.metadataLicense}</p>}
                {source.edition && (
                  <p>
                    {
                      {
                        kk: "Электрондық басылым",
                        ru: "Электронное издание",
                        en: "Digital edition",
                      }[locale]
                    }
                    : {source.edition}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p>{m.sourceUnavailable}</p>
      )}
      {rightsRecords?.map((rights, index) => {
        const evidence = safeSourceUrl(rights.evidenceUrl),
          license = safeSourceUrl(rights.licenseUrl);
        return (
          <div className="rights-record" key={rights.id ?? index}>
            <dl>
              <div>
                <dt>{m.rights}</dt>
                <dd>
                  {(
                    {
                      AUTHORIZED: m.authorizedRights,
                      METADATA_ONLY: m.metadataRights,
                      REVOKED: m.revokedRights,
                      UNVERIFIED: m.unverifiedRights,
                    } as Record<string, string>
                  )[rights.status] ?? m.unverifiedRights}
                </dd>
              </div>
              <div>
                <dt>{m.license}</dt>
                <dd>{rights.license}</dd>
              </div>
              <div>
                <dt>{m.jurisdiction}</dt>
                <dd>{rights.jurisdiction}</dd>
              </div>
              {rights.checkedAt && (
                <div>
                  <dt>{m.checked}</dt>
                  <dd>
                    {new Intl.DateTimeFormat(locale, {
                      dateStyle: "medium",
                    }).format(new Date(rights.checkedAt))}
                  </dd>
                </div>
              )}
            </dl>
            {rights.notes && (
              <details>
                <summary>
                  {
                    {
                      kk: "Құқықтарды тексеру туралы толығырақ",
                      ru: "Подробности проверки прав",
                      en: "Rights verification details",
                    }[locale]
                  }
                </summary>
                <p>{rights.notes}</p>
              </details>
            )}
            <div className="source-links">
              {license && (
                <a
                  className="text-link"
                  href={license}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {m.license}
                  <ExternalLink size={13} />
                </a>
              )}
              {evidence && (
                <a
                  className="text-link"
                  href={evidence}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {m.evidence}
                  <ExternalLink size={13} />
                </a>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
