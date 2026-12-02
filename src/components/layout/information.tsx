import { dictionary, type Locale } from "@/i18n";
export function Information({
  locale,
  page,
}: {
  locale: Locale;
  page: "about" | "contact" | "privacy" | "terms";
}) {
  const d = dictionary(locale),
    title =
      page === "about"
        ? d.aboutTitle
        : page === "contact"
          ? d.contactTitle
          : page === "privacy"
            ? d.privacyTitle
            : d.termsTitle,
    text =
      page === "about"
        ? d.aboutText
        : page === "contact"
          ? d.contactText
          : page === "privacy"
            ? d.privacyText
            : d.termsText;
  const contact = process.env.CONTACT_EMAIL;
  return (
    <article className="container prose-page">
      <span className="eyebrow">KITAPHANA / {d[page]}</span>
      <h1>{title}</h1>
      <p>{text}</p>
      {page === "contact" &&
        (contact ? (
          <a className="text-link" href={`mailto:${contact}`}>
            {contact}
          </a>
        ) : (
          <p>{d.contactUnavailable}</p>
        ))}
      {(page === "privacy" || page === "terms") && (
        <p className="legal-notice">{d.legalNotice}</p>
      )}
    </article>
  );
}
