import type { Locale } from "./index";

export const catalogShelves = ["reading", "poetry", "bibliography"] as const;
export type CatalogShelf = (typeof catalogShelves)[number];

export function catalogShelf(value: string | null | undefined): CatalogShelf {
  return value === "poetry" || value === "bibliography" ? value : "reading";
}

const kk = {
  workType: "Шығарма түрі",
  allWorkTypes: "Барлық шығармалар",
  prose: "Проза және танымдық кітаптар",
  fiction: "Романдар, повестер және әңгімелер",
  novel: "Романдар",
  novella: "Повестер",
  nonfiction: "Танымдық кітаптар",
  shelves: "Каталог бөлімдері",
  reading: "Оқуға болатын кітаптар",
  poetry: "Поэзия",
  bibliography: "Библиографиялық каталог",
  readingDescription:
    "Толықтығы, дереккөзі және оқуға рұқсаты тексерілген кітаптар. Әр басылымның тілі карточкасында көрсетілген. Жеке өлеңдер мен мәтінсіз жазбалар бөлек бөлімдерде сақталған.",
  poetryDescription:
    "Дереккөздері тексерілген авторлық жинақтар. Жеке өлеңдер — бір жинақтың ішіндегі бөлімдер; олар бөлек кітап ретінде есептелмейді.",
  bibliographyDescription:
    "Барлық библиографиялық жазбалар, соның ішінде толық мәтіні қолжетімсіз шығармалар. Карточканың болуы кітапты осы жерден оқуға болатынын білдірмейді.",
  readingAvailability:
    "Бұл бөлімде тек тексерілген толық кітаптар көрсетіледі. Мәтінсіз жазбаларды библиографиялық каталогтан іздеңіз.",
  readingEmpty: "Сұрауыңызға сай тексерілген толық кітап табылмады",
  readingEmptyDescription:
    "Іздеу шарттарын өзгертіңіз. Өлеңдер «Поэзия» бөлімінде, мәтіні жоқ шығармалар библиографиялық каталогта сақталған.",
} as const;

type Messages = { [K in keyof typeof kk]: string };
const ru: Messages = {
  workType: "Вид произведения",
  allWorkTypes: "Все произведения",
  prose: "Проза и познавательные книги",
  fiction: "Романы, повести и рассказы",
  novel: "Романы",
  novella: "Повести",
  nonfiction: "Познавательные книги",
  shelves: "Разделы каталога",
  reading: "Книги для чтения",
  poetry: "Поэзия",
  bibliography: "Библиографический каталог",
  readingDescription:
    "Книги с проверенными полным текстом, источником и разрешением на чтение. Язык издания указан на каждой карточке. Отдельные стихотворения и записи без текста находятся в других разделах.",
  poetryDescription:
    "Авторские сборники с проверенными источниками. Отдельные стихотворения — разделы внутри сборника, а не отдельные книги.",
  bibliographyDescription:
    "Все библиографические записи, включая произведения без доступного полного текста. Наличие карточки не означает, что книгу можно прочитать здесь.",
  readingAvailability:
    "В этом разделе показаны только проверенные полные книги. Записи без текста ищите в библиографическом каталоге.",
  readingEmpty: "По вашему запросу нет проверенных полных книг",
  readingEmptyDescription:
    "Измените условия поиска. Стихотворения находятся в разделе «Поэзия», а записи без текста — в библиографическом каталоге.",
};
const en: Messages = {
  workType: "Work type",
  allWorkTypes: "All works",
  prose: "Prose and nonfiction",
  fiction: "Novels, novellas and stories",
  novel: "Novels",
  novella: "Novellas",
  nonfiction: "Nonfiction",
  shelves: "Catalog sections",
  reading: "Books to read",
  poetry: "Poetry",
  bibliography: "Bibliographic catalog",
  readingDescription:
    "Books with verified complete text, provenance and reading permission. Each card shows the edition language. Individual poems and records without text have separate sections.",
  poetryDescription:
    "Author collections with verified provenance. Individual poems are navigable sections within a collection, not separate book cards.",
  bibliographyDescription:
    "All bibliographic records, including works without an available complete text. A catalog card does not mean the book can be read here.",
  readingAvailability:
    "This section contains verified complete books only. Find records without text in the bibliographic catalog.",
  readingEmpty: "No verified complete books match your search",
  readingEmptyDescription:
    "Try different filters. Poems remain in Poetry, and records without text remain in the bibliographic catalog.",
};

export function fullBookMessages(locale: Locale): Messages {
  return { kk, ru, en }[locale];
}
