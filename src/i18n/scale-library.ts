import type { Locale } from "./index";

const en = {
  browse: "Explore the catalogue",
  english: "English books",
  russian: "Russian literature",
  kazakh: "Kazakh literature",
  perPage: "Books per page",
  go: "Go",
  total: "Catalogue records",
  readable: "Readable books",
  metadata: "Metadata only",
  storage: "Stored reading files",
  jobs: "Import jobs",
  pause: "Pause",
  resume: "Resume",
  paused: "Paused",
};
type Messages = { [K in keyof typeof en]: string };
const ru: Messages = {
  browse: "Разделы каталога",
  english: "Книги на английском",
  russian: "Русская литература",
  kazakh: "Казахская литература",
  perPage: "Книг на странице",
  go: "Перейти",
  total: "Записей в каталоге",
  readable: "Доступно для чтения",
  metadata: "Только сведения",
  storage: "Хранилище книг",
  jobs: "Задания импорта",
  pause: "Приостановить",
  resume: "Продолжить",
  paused: "Приостановлен",
};
const kk: Messages = {
  browse: "Каталог бөлімдері",
  english: "Ағылшын тіліндегі кітаптар",
  russian: "Орыс әдебиеті",
  kazakh: "Қазақ әдебиеті",
  perPage: "Беттегі кітап саны",
  go: "Өту",
  total: "Каталог жазбалары",
  readable: "Оқуға қолжетімді",
  metadata: "Тек мәліметтер",
  storage: "Кітаптар қоймасы",
  jobs: "Импорт тапсырмалары",
  pause: "Кідірту",
  resume: "Жалғастыру",
  paused: "Кідіртілген",
};
export const scaleMessages = (locale: Locale): Messages =>
  ({ en, ru, kk })[locale];
