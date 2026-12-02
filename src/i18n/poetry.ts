import type { Locale } from "./index";
export function poetryMessages(locale: Locale) {
  return {
    kk: {
      title: "Өлеңдер жинағы",
      selected:
        "Дереккөздері тексерілген таңдамалы өлеңдер. Бұл автордың барлық өлеңдерінің толық басылымы емес.",
      poems: "өлең",
      contents: "Жинақтағы өлеңдер",
      read: "Оқу",
      legacy:
        "Бұл — бұрынғы жеке өлеңнің оқу нұсқасы. Оның сақталған орны мен бетбелгілері сақталған.",
      collection: "Автордың өлеңдер жинағына өту",
      sources: "Басылым дереккөздері",
      genres: "Шығармалардың жанрлары",
    },
    ru: {
      title: "Сборники стихотворений",
      selected:
        "Избранные стихотворения с проверенными источниками. Это не полное собрание всех стихов автора.",
      poems: "стихотворений",
      contents: "Стихотворения в сборнике",
      read: "Читать",
      legacy:
        "Это прежняя отдельная версия стихотворения. Её сохранённая позиция и закладки сохранены.",
      collection: "Открыть авторский сборник",
      sources: "Источники изданий",
      genres: "Жанры произведений",
    },
    en: {
      title: "Poetry collections",
      selected:
        "Selected poems with verified provenance. This is not a complete edition of all the author's poems.",
      poems: "poems",
      contents: "Poems in this collection",
      read: "Read",
      legacy:
        "This is the earlier individual poem edition. Its saved position and bookmarks are preserved.",
      collection: "Open the author's collection",
      sources: "Edition sources",
      genres: "Genres of the works",
    },
  }[locale];
}
