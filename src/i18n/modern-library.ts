import type { Locale } from "./index";

const kk = {
  contemporaryKazakh: "Заманауи қазақ әдебиеті",
  contemporary: "Заманауи шығармалар",
  period: "Әдеби кезең",
  allPeriods: "Барлық кезеңдер",
  periodDescription:
    "Заманауи шығармалар дереккөздер бойынша тексерілген. Қайта басылған жыл шығарманың жасы ретінде қолданылмайды.",
  contemporaryDescription:
    "Осы сайтта толық оқуға болатын заманауи қазақша кітаптар.",
  contemporaryEmpty:
    "Заманауи қазақша кітаптардың осы сайтта оқуға рұқсат етілген толық мәтіндері әзірге қосылмаған.",
  officialCatalog: "Ресми оқу және сатып алу сілтемелері",
  kazakhNovels: "Қазақ романдары",
  recommended: "Ұсынылатын кітаптар",
  recommendedDescription:
    "Редакциялық таңдау: қазақ прозасы мен толық оқуға болатын шығармалар.",
  newBooks: "Жаңа кітаптар",
  newDescription:
    "Каталогқа жаңадан қосылған толық мәтіндер. Шығарманың шыққан жылы карточкасында көрсетілген.",
  officialAccess: "Ресми сайттағы кітап",
  officialAccessDescription:
    "Бұл сілтемелер автордың, баспаның немесе ресми кітапхананың сайтына апарады. Мұнда толық мәтін орналастырылмаған.",
  readOfficial: "Ресми сайтта оқу",
  buyOfficial: "Ресми сайтта сатып алу",
  openLicensed: "Ашық лицензиялы кітаптар",
} as const;

type Messages = { [K in keyof typeof kk]: string };
const ru: Messages = {
  contemporaryKazakh: "Современная казахская литература",
  contemporary: "Современные произведения",
  period: "Литературный период",
  allPeriods: "Все периоды",
  periodDescription:
    "Современность произведений проверена по источникам. Год переиздания не используется как возраст произведения.",
  contemporaryDescription:
    "Современные книги на казахском с полным чтением на сайте.",
  contemporaryEmpty:
    "Разрешённые полные тексты современных книг на казахском пока не подключены для чтения на сайте.",
  officialCatalog: "Официальные ссылки на чтение и покупку",
  kazakhNovels: "Казахские романы",
  recommended: "Рекомендуемые книги",
  recommendedDescription:
    "Редакционный выбор: казахская проза и произведения с полным текстом.",
  newBooks: "Новые книги",
  newDescription:
    "Полные тексты, недавно добавленные в каталог. Год публикации произведения указан на карточке.",
  officialAccess: "Книга на официальном сайте",
  officialAccessDescription:
    "Ссылки ведут на сайт автора, издательства или официальной библиотеки. Полный текст здесь не размещён.",
  readOfficial: "Читать на официальном сайте",
  buyOfficial: "Купить на официальном сайте",
  openLicensed: "Книги с открытыми лицензиями",
};
const en: Messages = {
  contemporaryKazakh: "Contemporary Kazakh literature",
  contemporary: "Contemporary works",
  period: "Literary period",
  allPeriods: "All periods",
  periodDescription:
    "Contemporary works verified against sources. A reprint date is not treated as the work’s original publication date.",
  contemporaryDescription:
    "Contemporary books in Kazakh available to read in full on this site.",
  contemporaryEmpty:
    "Licensed complete contemporary books in Kazakh have not yet been added for reading on this site.",
  officialCatalog: "Official reading and purchase links",
  kazakhNovels: "Kazakh novels",
  recommended: "Recommended books",
  recommendedDescription:
    "An editorial selection of Kazakh prose and complete readable works.",
  newBooks: "New books",
  newDescription:
    "Complete texts recently added to the catalog. Each card shows the work’s publication year.",
  officialAccess: "Book on the official site",
  officialAccessDescription:
    "These links open the author, publisher or official library website. The full text is not hosted here.",
  readOfficial: "Read on the official site",
  buyOfficial: "Buy on the official site",
  openLicensed: "Openly licensed books",
};

export function modernLibraryMessages(locale: Locale): Messages {
  return { kk, ru, en }[locale];
}
