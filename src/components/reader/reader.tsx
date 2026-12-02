"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  List,
  Settings2,
  Maximize,
  Minimize,
  X,
} from "lucide-react";
import type { Book as EpubBook, Rendition } from "epubjs";
import "./reader.css";
import { PdfPage } from "./pdf-page";
import { loadPdfOutline } from "./pdf-outline";
import {
  cleanPosition,
  readDrafts,
  removeDraft,
  samePosition,
  saveDraft,
  type ReadingDraft,
  type ReadingPosition,
} from "./progress-journal";

const readerFonts = {
  serif: '"Noto Serif", Cambria, "Times New Roman", "DejaVu Serif", serif',
  "sans-serif": '"Noto Sans", "Segoe UI", Arial, "DejaVu Sans", sans-serif',
};

const words = {
  kk: {
    back: "Кітапқа оралу",
    loading: "Кітап жүктелуде…",
    error: "Кітапты ашу мүмкін болмады",
    login: "Оқу үшін кіріңіз",
    contents: "Мазмұны",
    settings: "Оқу баптаулары",
    font: "Қаріп өлшемі",
    typeface: "Қаріп",
    line: "Жол аралығы",
    width: "Мәтін ені",
    dark: "Қараңғы",
    light: "Жарық",
    sepia: "Сепия",
    previous: "Алдыңғы",
    next: "Келесі",
    bookmark: "Бетбелгі қосу",
    bookmarks: "Бетбелгілер",
    saved: "Сақталды",
    saving: "Сақталуда…",
    saveError: "Сақталмады. Қайта көріңіз.",
    page: "Бет",
    format: "Пішім",
    close: "Жабу",
    serif: "Кертпелі",
    sans: "Кертпесіз",
    remove: "Өшіру",
    empty: "Бетбелгілер әлі жоқ",
    retry: "Қайталау",
    fullscreen: "Толық экран",
    exitFullscreen: "Толық экраннан шығу",
    fullscreenError: "Бұл браузерде толық экран қолжетімсіз",
    chapter: "Тарау",
    oled: "OLED",
    previousChapter: "Алдыңғы тарау",
    nextChapter: "Келесі тарау",
    tools: "Оқу құралдары",
    focus: "Назарды оқуға аудару",
    showControls: "Басқару құралдарын көрсету",
    zoom: "Масштаб",
    fitWidth: "Еніне сәйкестендіру",
    originalPdfColors: "PDF түпнұсқасының түстері",
    library: "Менің кітапханам",
    conflict:
      "Басқа құрылғыда жаңа орын сақталған. Осы құрылғыдағы сақталмаған орын сақталып тұр.",
    useSaved: "Сервердегі орынды ашу, жергілікті нұсқадан бас тарту",
    keepLocal: "Осы құрылғыдағы орынды сақтау",
    localWarning:
      "Құрылғыға сақтау қолжетімсіз. Орын серверге сақталғанша бетті жаппаңыз.",
    sessionChanged:
      "Сеанс өзгерді. Жергілікті орын сақталды; осы аккаунтқа қайта кіріңіз.",
    recovered: "Осы құрылғыдағы сақталмаған орын қалпына келтірілді.",
  },
  ru: {
    back: "К книге",
    loading: "Загрузка книги…",
    error: "Не удалось открыть книгу",
    login: "Войдите, чтобы читать",
    contents: "Оглавление",
    settings: "Настройки чтения",
    font: "Размер шрифта",
    typeface: "Гарнитура",
    line: "Межстрочный интервал",
    width: "Ширина текста",
    dark: "Тёмная",
    light: "Светлая",
    sepia: "Сепия",
    previous: "Назад",
    next: "Далее",
    bookmark: "Добавить закладку",
    bookmarks: "Закладки",
    saved: "Сохранено",
    saving: "Сохранение…",
    saveError: "Не сохранено. Повторите попытку.",
    page: "Страница",
    format: "Формат",
    close: "Закрыть",
    serif: "С засечками",
    sans: "Без засечек",
    remove: "Удалить",
    empty: "Закладок пока нет",
    retry: "Повторить",
    fullscreen: "Полный экран",
    exitFullscreen: "Выйти из полного экрана",
    fullscreenError: "Полный экран недоступен в этом браузере",
    chapter: "Глава",
    oled: "OLED",
    previousChapter: "Предыдущая глава",
    nextChapter: "Следующая глава",
    tools: "Инструменты чтения",
    focus: "Сосредоточиться на чтении",
    showControls: "Показать управление",
    zoom: "Масштаб",
    fitWidth: "По ширине",
    originalPdfColors: "Исходные цвета PDF",
    library: "Моя библиотека",
    conflict:
      "На другом устройстве сохранена новая позиция. Несохранённая позиция этого устройства сохранена отдельно.",
    useSaved: "Открыть сохранённую позицию, отказаться от местного черновика",
    keepLocal: "Сохранить позицию этого устройства",
    localWarning:
      "Хранилище устройства недоступно. Не закрывайте страницу до сохранения на сервере.",
    sessionChanged:
      "Сеанс изменился. Местная позиция сохранена; войдите в этот аккаунт снова.",
    recovered: "Восстановлена несохранённая позиция этого устройства.",
  },
  en: {
    back: "Back to book",
    loading: "Loading book…",
    error: "Unable to open this book",
    login: "Sign in to read",
    contents: "Contents",
    settings: "Reading settings",
    font: "Font size",
    typeface: "Typeface",
    line: "Line height",
    width: "Reading width",
    dark: "Dark",
    light: "Light",
    sepia: "Sepia",
    previous: "Previous",
    next: "Next",
    bookmark: "Add bookmark",
    bookmarks: "Bookmarks",
    saved: "Saved",
    saving: "Saving…",
    saveError: "Not saved. Please retry.",
    page: "Page",
    format: "Format",
    close: "Close",
    serif: "Serif",
    sans: "Sans serif",
    remove: "Delete",
    empty: "No bookmarks yet",
    retry: "Retry",
    fullscreen: "Fullscreen",
    exitFullscreen: "Exit fullscreen",
    fullscreenError: "Fullscreen is unavailable in this browser",
    chapter: "Chapter",
    oled: "OLED",
    previousChapter: "Previous chapter",
    nextChapter: "Next chapter",
    tools: "Reading tools",
    focus: "Focus on reading",
    showControls: "Show controls",
    zoom: "Zoom",
    fitWidth: "Fit to width",
    originalPdfColors: "Original PDF colours",
    library: "My library",
    conflict:
      "A newer position was saved on another device. This device's unsaved position is retained separately.",
    useSaved: "Open saved position and discard local draft",
    keepLocal: "Save this device's position",
    localWarning:
      "Device storage is unavailable. Keep this page open until the position is saved to the server.",
    sessionChanged:
      "Your session changed. Your local position is retained; sign in to this account again.",
    recovered: "Recovered this device's unsaved position.",
  },
};
type FileInfo = { id: string; format: "EPUB" | "PDF" };
type Position = ReadingPosition;
type ServerPosition = Position & { updatedAt: string };
type ReaderChapter = {
  id: string;
  label: string;
  href: string;
  depth: number;
  cfi?: string;
  pdfPage?: number;
};
type Mark = {
  id: string;
  bookFileId: string;
  epubCfi?: string | null;
  pdfPage?: number | null;
  label: string;
};
type ReaderData = {
  userId: string;
  book: { title: string; slug: string; id: string };
  files: FileInfo[];
  progress: ServerPosition | null;
  bookmarks: Mark[];
};
type Preferences = {
  theme: "dark" | "light" | "sepia" | "oled";
  size: number;
  family: "serif" | "sans-serif";
  line: number;
  width: number;
  originalPdfColors: boolean;
};
const defaults: Preferences = {
  theme: "dark",
  size: 18,
  family: "serif",
  line: 1.65,
  width: 680,
  originalPdfColors: false,
};
const readingThemes = {
  dark: { background: "#121218", color: "#e7e5eb", link: "#c4a6ff" },
  oled: { background: "#000000", color: "#d8d5df", link: "#c4a6ff" },
  light: { background: "#faf8f3", color: "#28231e", link: "#684294" },
  sepia: { background: "#efe4ce", color: "#403424", link: "#684294" },
};
const defaultSnapshot = JSON.stringify(defaults);
let memoryPreferences = defaultSnapshot;
function readPreferences() {
  try {
    return localStorage.getItem("kitaphana-reader") ?? memoryPreferences;
  } catch {
    return memoryPreferences;
  }
}
function subscribePreferences(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener("kitaphana-reader-change", listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener("kitaphana-reader-change", listener);
  };
}

export function Reader({
  locale,
  bookId,
  initialSection,
}: {
  locale: string;
  bookId: string;
  initialSection?: string;
}) {
  return (
    <ReaderInstance
      key={`${locale}:${bookId}:${initialSection ?? ""}`}
      locale={locale}
      bookId={bookId}
      initialSection={initialSection}
    />
  );
}

function ReaderInstance({
  locale,
  bookId,
  initialSection,
}: {
  locale: string;
  bookId: string;
  initialSection?: string;
}) {
  const t = words[locale as keyof typeof words] ?? words.kk;
  const appliedSection = useRef(false);
  const [data, setData] = useState<ReaderData | null>(null);
  const [error, setError] = useState("");
  const [unauthorized, setUnauthorized] = useState(false);
  const [fileId, setFileId] = useState("");
  const preferenceSnapshot = useSyncExternalStore(
    subscribePreferences,
    readPreferences,
    () => defaultSnapshot,
  );
  const preferences = useMemo<Preferences>(() => {
    try {
      const stored = JSON.parse(preferenceSnapshot);
      if (!stored || !["dark", "light", "sepia", "oled"].includes(stored.theme))
        return defaults;
      return {
        ...defaults,
        ...stored,
        originalPdfColors: stored.originalPdfColors === true,
        size: Math.min(32, Math.max(14, Number(stored.size) || defaults.size)),
        width: Math.min(
          1100,
          Math.max(320, Number(stored.width) || defaults.width),
        ),
        line: Math.min(
          2.4,
          Math.max(1.2, Number(stored.line) || defaults.line),
        ),
        family: stored.family === "sans-serif" ? "sans-serif" : "serif",
      };
    } catch {
      return defaults;
    }
  }, [preferenceSnapshot]);
  const setPreferences = useCallback((value: Preferences) => {
    memoryPreferences = JSON.stringify(value);
    try {
      localStorage.setItem("kitaphana-reader", memoryPreferences);
    } catch {
      /* Memory fallback keeps reading controls usable. */
    }
    window.dispatchEvent(new Event("kitaphana-reader-change"));
  }, []);
  const [panel, setPanel] = useState<
    "contents" | "settings" | "bookmarks" | null
  >(null);
  const [chapters, setChapters] = useState<ReaderChapter[]>([]);
  const [currentChapter, setCurrentChapter] = useState("");
  const [currentChapterId, setCurrentChapterId] = useState("");
  const [toolsOpen, setToolsOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [pdfZoom, setPdfZoom] = useState<number | null>(null);
  const [pdfFit, setPdfFit] = useState(100);
  const [pdfDocument, setPdfDocument] = useState<
    import("pdfjs-dist").PDFDocumentProxy | null
  >(null);
  const [percent, setPercent] = useState(0);
  const shell = useRef<HTMLElement>(null);
  const panelElement = useRef<HTMLDivElement>(null);
  const toolsButton = useRef<HTMLButtonElement>(null);
  const previousControl = useRef<HTMLElement | null>(null);
  const fullscreen = useSyncExternalStore(
    useCallback((listener: () => void) => {
      document.addEventListener("fullscreenchange", listener);
      return () => document.removeEventListener("fullscreenchange", listener);
    }, []),
    () => Boolean(document.fullscreenElement),
    () => false,
  );
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [loadedFileId, setLoadedFileId] = useState("");
  const ready = fileId !== "" && loadedFileId === fileId;
  const navigationReady = useRef(false);
  useEffect(() => {
    navigationReady.current = ready;
  }, [ready]);
  const [saveState, setSaveState] = useState("");
  const [marks, setMarks] = useState<Mark[]>([]);
  const [bookmarkSaving, setBookmarkSaving] = useState(false);
  const bookmarkInFlight = useRef(false);
  const retryAction = useRef<(() => Promise<void>) | null>(null);
  const pendingBookmark = useRef<{
    bookFileId: string;
    expectedUserId: string;
    epubCfi?: string;
    pdfPage?: number;
    label: string;
  } | null>(null);
  const viewer = useRef<HTMLDivElement>(null);
  const rendition = useRef<Rendition | null>(null);
  const epub = useRef<EpubBook | null>(null);
  const position = useRef<Position | null>(null);
  const dirty = useRef(false);
  const activeSave = useRef<Promise<void> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const owner = useRef<string | null>(null);
  const version = useRef<string | null>(null);
  const journal = useRef<ReadingDraft | null>(null);
  const blocked = useRef<"conflict" | "session" | null>(null);
  const mounted = useRef(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryAttempt = useRef(0);
  const retrySave = useRef<() => void>(() => {});
  const [conflict, setConflict] = useState<{
    local: ReadingDraft;
    current: ServerPosition | null;
  } | null>(null);
  const [localWarning, setLocalWarning] = useState(false);
  const deviceSafe = useRef(true);
  const [sessionChanged, setSessionChanged] = useState(false);
  const reflowing = useRef(false);
  const reflowGeneration = useRef(0);
  const invalidateReflow = useCallback(() => {
    reflowGeneration.current++;
    reflowing.current = false;
  }, []);
  const finishReflow = useCallback((generation: number) => {
    if (generation === reflowGeneration.current) reflowing.current = false;
  }, []);
  const recordLocation = useRef<
    | ((
        location: {
          start: { cfi: string; href?: string };
          atEnd?: boolean;
        },
        save?: boolean,
      ) => void)
    | null
  >(null);
  const file = data?.files.find((entry) => entry.id === fileId);
  const restoreControlsFocus = useCallback(() => {
    requestAnimationFrame(() => {
      const toggle = toolsButton.current;
      if (toggle?.getClientRects().length) toggle.focus();
      else if (
        previousControl.current?.isConnected &&
        previousControl.current.getClientRects().length
      )
        previousControl.current.focus();
      else
        shell.current
          ?.querySelector<HTMLAnchorElement>(".reader-toolbar a")
          ?.focus();
    });
  }, []);

  const persist = useCallback(
    async (keepalive = true) => {
      while (activeSave.current) await activeSave.current;
      if (
        !position.current ||
        !dirty.current ||
        !owner.current ||
        blocked.current
      )
        return;
      const current = cleanPosition(position.current);
      const currentReference = position.current;
      const draft = journal.current;
      const expectedUpdatedAt = version.current;
      const expectedUserId = owner.current;
      setSaveState(t.saving);
      const pending = (async () => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 12_000);
        try {
          const response = await fetch(`/api/progress/${bookId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...current,
              expectedUpdatedAt,
              expectedUserId,
            }),
            keepalive,
            signal: controller.signal,
          });
          const payload = await response.json();
          if (
            response.status === 401 ||
            payload.error?.code === "SESSION_CHANGED"
          ) {
            blocked.current = "session";
            setSessionChanged(true);
            setSaveState(t.sessionChanged);
            return;
          }
          if (
            response.status === 409 &&
            payload.error?.code === "PROGRESS_CONFLICT"
          ) {
            const remote = payload.data?.current as ServerPosition | null;
            if (remote?.updatedAt && samePosition(position.current, remote)) {
              version.current = remote.updatedAt;
              dirty.current = false;
              if (journal.current)
                removeDraft(expectedUserId, bookId, journal.current);
              journal.current = null;
              setLocalWarning(false);
              setSaveState(t.saved);
              return;
            }
            const local = journal.current ?? draft;
            if (local) {
              blocked.current = "conflict";
              setConflict({ local, current: payload.data?.current ?? null });
            }
            setSaveState(t.conflict);
            return;
          }
          if (!response.ok || typeof payload.data?.updatedAt !== "string")
            throw new Error();
          version.current = payload.data.updatedAt;
          retryAttempt.current = 0;
          if (retryTimer.current) clearTimeout(retryTimer.current);
          if (position.current === currentReference) {
            dirty.current = false;
            if (draft) removeDraft(expectedUserId, bookId, draft);
            if (journal.current?.id === draft?.id) journal.current = null;
            setLocalWarning(false);
          } else if (journal.current) {
            // Movements made while this tab's previous save was in flight descend
            // from that acknowledged version, not from another device's version.
            journal.current = {
              ...journal.current,
              expectedUpdatedAt: version.current,
            };
            setLocalWarning(
              !saveDraft(expectedUserId, bookId, journal.current),
            );
          }
          setSaveState(t.saved);
        } catch {
          setSaveState(t.saveError);
          if (mounted.current && !blocked.current) {
            if (retryTimer.current) clearTimeout(retryTimer.current);
            retryTimer.current = setTimeout(
              () => retrySave.current(),
              Math.min(30_000, 1500 * 2 ** Math.min(5, retryAttempt.current++)),
            );
          }
        } finally {
          clearTimeout(timeout);
        }
      })();
      activeSave.current = pending;
      await pending;
      if (activeSave.current === pending) activeSave.current = null;
    },
    [bookId, t],
  );

  const remember = useCallback(
    (value: Position) => {
      if (blocked.current) return;
      if (!dirty.current && samePosition(position.current, value)) {
        setPercent(value.progressPercent);
        return;
      }
      position.current = value;
      setPercent(value.progressPercent);
      dirty.current = true;
      if (owner.current) {
        const previous = journal.current;
        const draft: ReadingDraft = {
          id: crypto.randomUUID(),
          position: cleanPosition(value),
          expectedUpdatedAt: version.current,
          changedAt: Date.now(),
        };
        journal.current = draft;
        deviceSafe.current = saveDraft(owner.current, bookId, draft, previous);
        setLocalWarning(!deviceSafe.current);
        if (blocked.current === "conflict")
          setConflict((current) =>
            current ? { ...current, local: draft } : current,
          );
      }
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        void persist();
      }, 1200);
    },
    [persist, bookId],
  );

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/reader/${bookId}`, { signal: controller.signal })
      .then(async (response) => {
        if (response.status === 401) setUnauthorized(true);
        const json = await response.json();
        if (!response.ok) throw new Error(t.error);
        const result = json.data as ReaderData;
        if (!result.userId) throw new Error(t.error);
        owner.current = result.userId;
        version.current = result.progress?.updatedAt ?? null;
        let initial: Position | null = result.progress
          ? cleanPosition(result.progress)
          : null;
        const draft = readDrafts(result.userId, bookId).find((item) =>
          result.files.some((file) => file.id === item.position.bookFileId),
        );
        if (draft) {
          if (samePosition(initial, draft.position))
            removeDraft(result.userId, bookId, draft);
          else if (draft.expectedUpdatedAt === version.current) {
            initial = draft.position;
            journal.current = draft;
            dirty.current = true;
            setSaveState(t.recovered);
          } else {
            blocked.current = "conflict";
            journal.current = draft;
            setConflict({ local: draft, current: result.progress });
            setSaveState(t.conflict);
          }
        }
        setData(result);
        setMarks(result.bookmarks ?? []);
        const resume =
          result.files.find((item) => item.id === initial?.bookFileId) ??
          result.files[0];
        if (!resume) throw new Error(t.error);
        setFileId(resume.id);
        setPage(initial?.bookFileId === resume.id ? (initial.pdfPage ?? 1) : 1);
        position.current = initial;
        setPercent(initial?.progressPercent ?? 0);
      })
      .catch((cause: Error) => {
        if (cause.name !== "AbortError") setError(cause.message);
      });
    return () => controller.abort();
  }, [bookId, t]);

  useEffect(() => {
    mounted.current = true;
    retrySave.current = () => {
      void persist();
    };
    const onLeave = () => {
      void persist(true);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") onLeave();
    };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (dirty.current && !deviceSafe.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("pagehide", onLeave);
    window.addEventListener("online", onLeave);
    window.addEventListener("focus", onLeave);
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("visibilitychange", onVisibility);
    const interval = setInterval(() => {
      void persist();
    }, 15000);
    return () => {
      mounted.current = false;
      window.removeEventListener("pagehide", onLeave);
      window.removeEventListener("online", onLeave);
      window.removeEventListener("focus", onLeave);
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("visibilitychange", onVisibility);
      clearInterval(interval);
      if (timer.current) clearTimeout(timer.current);
      if (retryTimer.current) clearTimeout(retryTimer.current);
      void persist(true);
    };
  }, [persist]);

  useEffect(() => {
    if (!file) return;
    let disposed = false;
    const controller = new AbortController();
    let book: EpubBook | undefined;
    let task: import("pdfjs-dist").PDFDocumentLoadingTask | undefined;
    async function open() {
      const response = await fetch(`/api/files/${file!.id}`, {
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(t.error);
      const bytes = await response.arrayBuffer();
      if (disposed) return;
      if (file!.format === "EPUB") {
        const { default: createBook, EpubCFI } = await import("epubjs");
        if (disposed || !viewer.current) return;
        book = createBook(bytes);
        epub.current = book;
        const view = book.renderTo(viewer.current, {
          width: "100%",
          height: "100%",
          flow: "paginated",
          spread: "none",
          allowScriptedContent: false,
        });
        rendition.current = view;
        view.on("keydown", (event: KeyboardEvent) => {
          if (event.key === "Escape") {
            setFocusMode(false);
            setPanel(null);
            setToolsOpen(false);
            restoreControlsFocus();
            return;
          }
          if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey)
            return;
          if (blocked.current || !navigationReady.current) return;
          if (
            event.target instanceof HTMLElement &&
            event.target.matches("input,select,textarea,[contenteditable]")
          )
            return;
          if (event.key === "ArrowRight") {
            event.preventDefault();
            invalidateReflow();
            void view.next();
          }
          if (event.key === "ArrowLeft") {
            event.preventDefault();
            invalidateReflow();
            void view.prev();
          }
        });
        const navigation = await book.loaded.navigation;
        type NavItem = {
          id: string;
          label: string;
          href: string;
          subitems?: NavItem[];
        };
        const flatten = (items: NavItem[], depth = 0): ReaderChapter[] =>
          items.flatMap((item, index) => [
            {
              id: item.id || `${depth}-${index}-${item.href}`,
              label: item.label.trim(),
              href: item.href,
              depth,
            },
            ...flatten(item.subitems ?? [], depth + 1),
          ]);
        const actualChapters = flatten(navigation.toc);
        const comparator = new EpubCFI();
        // Resolve original anchors to distinguish nested chapters in one XHTML file.
        for (const chapter of actualChapters) {
          try {
            const section = book.spine.get(chapter.href);
            if (!section) continue;
            const document = await section.load(book.load.bind(book));
            const fragment = chapter.href.split("#")[1];
            const target = fragment
              ? document.getElementById(decodeURIComponent(fragment))
              : document.querySelector("body");
            if (target) chapter.cfi = section.cfiFromElement(target);
          } catch {
            /* Retain original href navigation when an edition lacks its anchor. */
          }
          if (disposed) return;
        }
        setChapters(actualChapters);
        // Keep vertical native scrolling while allowing horizontal reader gestures.
        // Without this Chromium may cancel the touch sequence before touchend.
        view.hooks.content.register((contents: { document: Document }) => {
          contents.document.documentElement.style.touchAction = "pan-y";
          contents.document.body.style.touchAction = "pan-y";
        });
        let touch: { x: number; y: number; time: number } | null = null;
        view.on("touchstart", (event: TouchEvent) => {
          if (blocked.current || !navigationReady.current) return;
          const target = event.target as Element | null;
          if (
            event.touches.length !== 1 ||
            target?.closest?.("a,button,input,select,textarea") ||
            target?.ownerDocument?.getSelection()?.toString()
          ) {
            touch = null;
            return;
          }
          touch = {
            x: event.touches[0].clientX,
            y: event.touches[0].clientY,
            time: Date.now(),
          };
        });
        view.on("touchend", (event: TouchEvent) => {
          if (blocked.current || !navigationReady.current) return;
          if (!touch || event.changedTouches.length !== 1) return;
          const dx = event.changedTouches[0].clientX - touch.x,
            dy = event.changedTouches[0].clientY - touch.y;
          const selected = (event.target as Node | null)?.ownerDocument
            ?.getSelection()
            ?.toString();
          if (
            !selected &&
            Date.now() - touch.time < 1000 &&
            Math.abs(dx) > 60 &&
            Math.abs(dx) > Math.abs(dy) * 1.5
          ) {
            invalidateReflow();
            if (dx < 0) void view.next();
            else void view.prev();
          }
          touch = null;
        });
        const previous = position.current;
        const requestedSection =
          !appliedSection.current && !dirty.current && initialSection
            ? actualChapters.find((chapter) => chapter.href === initialSection)
            : undefined;
        await view.display(
          requestedSection?.href ??
            (previous?.bookFileId === file!.id ? previous.epubCfi : undefined),
        );
        if (requestedSection) {
          appliedSection.current = true;
          const url = new URL(window.location.href);
          url.searchParams.delete("section");
          window.history.replaceState(window.history.state, "", url);
        }
        await book.locations.generate(400);
        if (disposed) return;
        const rememberLocation = (
          location: {
            start: { cfi: string; href?: string };
            atEnd?: boolean;
          },
          save = true,
        ) => {
          if (reflowing.current) return;
          const href = location.start.href?.split("#")[0];
          let chapter = actualChapters.find(
            (item) => item.href.split("#")[0] === href,
          );
          for (const candidate of actualChapters) {
            if (
              candidate.cfi &&
              comparator.compare(candidate.cfi, location.start.cfi) <= 0 &&
              (!chapter?.cfi ||
                comparator.compare(candidate.cfi, chapter.cfi) >= 0)
            )
              chapter = candidate;
          }
          if (chapter) {
            setCurrentChapter(chapter.label);
            setCurrentChapterId(chapter.id);
          }
          const percent = location.atEnd
            ? 100
            : Math.max(
                0,
                Math.min(
                  100,
                  book!.locations.percentageFromCfi(location.start.cfi) * 100,
                ),
              );
          if (!save) {
            // Reflow changes visible page boundaries, not the chosen source anchor.
            setPercent(position.current?.progressPercent ?? percent);
            return;
          }
          remember({
            bookFileId: file!.id,
            locationType: "EPUB_CFI",
            epubCfi: location.start.cfi,
            progressPercent: Number.isFinite(percent) ? percent : 0,
          });
        };
        view.on("relocated", rememberLocation);
        recordLocation.current = rememberLocation;
        // The first display happens before location generation. Record it explicitly
        // so a reader can bookmark the opening page without turning a page first.
        if (view.location?.start?.cfi)
          rememberLocation(
            view.location,
            Boolean(requestedSection) ||
              !(previous?.bookFileId === file!.id && previous.epubCfi),
          );
        if (dirty.current && !blocked.current) void persist();
        setLoadedFileId(file!.id);
      } else {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
        task = pdfjs.getDocument({
          data: new Uint8Array(bytes),
          cMapUrl: "/pdfjs/cmaps/",
          cMapPacked: true,
          standardFontDataUrl: "/pdfjs/standard_fonts/",
          wasmUrl: "/pdfjs/wasm/",
        });
        const document = await task.promise;
        if (disposed) {
          await task.destroy();
          return;
        }
        const outline = await loadPdfOutline(document).catch(() => []);
        if (disposed) return;
        setChapters(outline);
        setPdfDocument(document);
        setPage((current) => Math.min(document.numPages, Math.max(1, current)));
        setPageCount(document.numPages);
        setLoadedFileId(file!.id);
      }
    }
    open().catch((cause: Error) => {
      if (!disposed && cause.name !== "AbortError")
        setError(cause.message || t.error);
    });
    return () => {
      disposed = true;
      controller.abort();
      rendition.current = null;
      recordLocation.current = null;
      invalidateReflow();
      epub.current = null;
      book?.destroy();
      if (task) void task.destroy();
    };
  }, [
    file,
    remember,
    persist,
    t,
    invalidateReflow,
    restoreControlsFocus,
    initialSection,
  ]);

  useEffect(() => {
    const { background, color, link } = readingThemes[preferences.theme];
    const view = rendition.current;
    const anchor =
      position.current?.bookFileId === fileId
        ? position.current.epubCfi
        : undefined;
    const generation = ++reflowGeneration.current;
    if (view) reflowing.current = true;
    const apply = () =>
      rendition.current?.themes.default({
        body: {
          background: `${background} !important`,
          color: `${color} !important`,
          "font-family": `${readerFonts[preferences.family]} !important`,
          "font-size": `${preferences.size}px !important`,
          "line-height": `${preferences.line} !important`,
          padding: "20px !important",
        },
        a: {
          color: `${link} !important`,
          "text-decoration": "underline !important",
          "text-underline-offset": "0.15em",
        },
        ".poem p, .poem .stanza, .poem .verse": {
          "text-indent": "0 !important",
          "text-align": "start",
        },
        ".poem .stanza, .poem .verse": {
          "white-space": "pre-wrap",
          "margin-block": "0 1.15em",
        },
        ".prose p + p": {
          "text-indent": "1.4em",
        },
        ".prose h1, .prose h2, .poem h1, .poem h2, .reading-poem h1, .reading-poem h2":
          {
            "line-height": "1.3",
            "margin-block": "1.5em 0.75em",
            "break-after": "avoid",
          },
        img: { "max-width": "100% !important" },
      });
    apply();
    if (viewer.current && view)
      view.resize(viewer.current.clientWidth, viewer.current.clientHeight);
    let disposed = false;
    const frame = requestAnimationFrame(() => {
      if (!view || disposed || generation !== reflowGeneration.current) return;
      const restore = anchor ? view.display(anchor) : Promise.resolve();
      void restore
        .then(() => {
          if (disposed || generation !== reflowGeneration.current) return;
          reflowing.current = false;
          if (view.location?.start?.cfi)
            recordLocation.current?.(view.location, false);
        })
        .catch(() => {
          if (!disposed && generation === reflowGeneration.current) {
            reflowing.current = false;
            setSaveState(t.saveError);
          }
        });
    });
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      finishReflow(generation);
    };
  }, [preferences, ready, fileId, t, finishReflow]);

  useEffect(() => {
    const element = viewer.current;
    if (!element || !ready || file?.format !== "EPUB") return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      const scheduledGeneration = reflowGeneration.current;
      frame = requestAnimationFrame(() => {
        if (scheduledGeneration !== reflowGeneration.current) return;
        const view = rendition.current,
          anchor = position.current?.epubCfi;
        if (!view || !anchor) return;
        const generation = ++reflowGeneration.current;
        reflowing.current = true;
        view.resize(element.clientWidth, element.clientHeight);
        void view
          .display(anchor)
          .then(() => {
            if (generation === reflowGeneration.current) {
              reflowing.current = false;
              if (view.location?.start?.cfi)
                recordLocation.current?.(view.location, false);
            }
          })
          .catch(() => {
            if (generation === reflowGeneration.current)
              reflowing.current = false;
          });
      });
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [ready, file]);

  useEffect(() => {
    if (!ready || file?.format !== "PDF" || !pageCount) return;
    const frame = requestAnimationFrame(() =>
      remember({
        bookFileId: file.id,
        locationType: "PDF_PAGE",
        pdfPage: page,
        progressPercent:
          pageCount === 1 ? 100 : ((page - 1) / (pageCount - 1)) * 100,
      }),
    );
    return () => cancelAnimationFrame(frame);
  }, [page, ready, file, pageCount, remember]);

  const pdfError = useCallback(() => setError(t.error), [t]);

  const turn = useCallback(
    (direction: number) => {
      if (blocked.current || !ready) return;
      invalidateReflow();
      if (file?.format === "EPUB") {
        if (
          viewer.current &&
          !matchMedia("(prefers-reduced-motion: reduce)").matches
        )
          viewer.current.animate([{ opacity: 0.65 }, { opacity: 1 }], {
            duration: 160,
            easing: "ease-out",
          });
        if (direction < 0) void rendition.current?.prev();
        else void rendition.current?.next();
      } else
        setPage((current) =>
          Math.max(1, Math.min(pageCount, current + direction)),
        );
    },
    [file, pageCount, ready, invalidateReflow],
  );
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setFocusMode(false);
        setToolsOpen(false);
        setPanel(null);
        restoreControlsFocus();
        return;
      }
      if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey)
        return;
      if (
        (event.target instanceof HTMLElement &&
          (event.target.matches("input,select,textarea,button") ||
            event.target.isContentEditable)) ||
        panel
      )
        return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        turn(1);
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        turn(-1);
      }
    };
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, [turn, panel, restoreControlsFocus]);

  const navigatePosition = async (value: Position | null) => {
    invalidateReflow();
    position.current = value;
    setPercent(value?.progressPercent ?? 0);
    const nextFile =
      data?.files.find((item) => item.id === value?.bookFileId) ??
      data?.files[0];
    if (!nextFile) return;
    if (nextFile.id !== fileId) {
      setLoadedFileId("");
      setFileId(nextFile.id);
      setPage(value?.pdfPage ?? 1);
      setChapters([]);
    } else if (nextFile.format === "EPUB") {
      await rendition.current?.display(value?.epubCfi);
    } else setPage(value?.pdfPage ?? 1);
  };

  async function resolveConflict(keepLocal: boolean) {
    if (!conflict || !owner.current) return;
    try {
      const response = await fetch(`/api/reader/${bookId}`);
      const payload = await response.json();
      if (!response.ok || payload.data?.userId !== owner.current) {
        blocked.current = "session";
        setSessionChanged(true);
        setSaveState(t.sessionChanged);
        return;
      }
      const latest = payload.data as ReaderData;
      version.current = latest.progress?.updatedAt ?? null;
      const draft = conflict.local;
      blocked.current = null;
      setConflict(null);
      if (keepLocal) {
        const revised = {
          ...draft,
          id: crypto.randomUUID(),
          expectedUpdatedAt: version.current,
          changedAt: Date.now(),
        };
        journal.current = revised;
        dirty.current = true;
        deviceSafe.current = saveDraft(owner.current, bookId, revised, draft);
        setLocalWarning(!deviceSafe.current);
        await navigatePosition(revised.position);
        await persist();
      } else {
        removeDraft(owner.current, bookId, draft);
        journal.current = null;
        dirty.current = false;
        setLocalWarning(false);
        setSaveState(t.saved);
        await navigatePosition(
          latest.progress ? cleanPosition(latest.progress) : null,
        );
      }
    } catch {
      setSaveState(t.saveError);
    }
  }

  const chapterIndex = chapters.findIndex(
    (chapter) => chapter.id === currentChapterId,
  );
  const changeChapter = (direction: number) => {
    if (blocked.current || !ready) return;
    const next = chapters[chapterIndex + direction];
    if (next) {
      invalidateReflow();
      void rendition.current?.display(next.href);
    }
  };
  const togglePanel = (next: "contents" | "settings" | "bookmarks") => {
    previousControl.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setPanel((current) => (current === next ? null : next));
    setToolsOpen(false);
    requestAnimationFrame(() => panelElement.current?.focus());
  };

  async function ensureCurrentOwner() {
    const response = await fetch(`/api/reader/${bookId}`);
    if (response.status === 401) {
      blocked.current = "session";
      setSessionChanged(true);
      setSaveState(t.sessionChanged);
      return false;
    }
    if (!response.ok) throw new Error();
    const payload = await response.json();
    if (payload.data?.userId !== owner.current) {
      blocked.current = "session";
      setSessionChanged(true);
      setSaveState(t.sessionChanged);
      return false;
    }
    return true;
  }

  async function addBookmark(retry = false) {
    if (bookmarkInFlight.current) return;
    const current = position.current;
    if (
      (!retry && (!current || current.bookFileId !== fileId)) ||
      !owner.current ||
      blocked.current
    )
      return;
    if (!retry && current)
      pendingBookmark.current = {
        bookFileId: fileId,
        expectedUserId: owner.current,
        ...(current.locationType === "EPUB_CFI"
          ? { epubCfi: current.epubCfi }
          : { pdfPage: current.pdfPage }),
        label:
          `${data?.book.title} · ${current.locationType === "PDF_PAGE" ? current.pdfPage : Math.round(current.progressPercent) + "%"}`.slice(
            0,
            200,
          ),
      };
    const payload = pendingBookmark.current;
    if (!payload) return;
    bookmarkInFlight.current = true;
    setBookmarkSaving(true);
    setSaveState(t.saving);
    try {
      if (retry) {
        if (!(await ensureCurrentOwner())) return;
        // The previous response may have been lost after a successful commit.
        const response = await fetch(`/api/bookmarks/${bookId}`);
        if (!response.ok) throw new Error();
        const existing = (await response.json()).data as Mark[];
        const committed = existing.find(
          (mark) =>
            mark.bookFileId === payload.bookFileId &&
            mark.epubCfi === (payload.epubCfi ?? null) &&
            mark.pdfPage === (payload.pdfPage ?? null) &&
            mark.label === payload.label,
        );
        if (committed) {
          setMarks(existing);
          pendingBookmark.current = null;
          retryAction.current = null;
          setSaveState(t.saved);
          return;
        }
      }
      const response = await fetch(`/api/bookmarks/${bookId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await response.json();
      if (response.status === 401 || json.error?.code === "SESSION_CHANGED") {
        blocked.current = "session";
        setSessionChanged(true);
        setSaveState(t.sessionChanged);
        return;
      }
      if (!response.ok) throw new Error();
      setMarks((items) =>
        items.some((mark) => mark.id === json.data.id)
          ? items
          : [...items, json.data],
      );
      pendingBookmark.current = null;
      retryAction.current = null;
      setSaveState(t.saved);
    } catch {
      retryAction.current = () => addBookmark(true);
      setSaveState(t.saveError);
    } finally {
      bookmarkInFlight.current = false;
      setBookmarkSaving(false);
    }
  }

  async function deleteBookmark(id: string) {
    if (blocked.current) return;
    try {
      if (!(await ensureCurrentOwner())) return;
      const response = await fetch(`/api/bookmarks/${bookId}/${id}`, {
        method: "DELETE",
      });
      if (!response.ok) throw new Error();
      setMarks((items) => items.filter((item) => item.id !== id));
      retryAction.current = null;
      setSaveState(t.saved);
    } catch {
      retryAction.current = () => deleteBookmark(id);
      setSaveState(t.saveError);
    }
  }

  const { background, color } = readingThemes[preferences.theme];
  return (
    <section
      ref={shell}
      className={`reader-shell ${panel === "contents" ? "reader-with-toc" : ""} ${focusMode ? "reader-focus-mode" : ""}`}
      data-reading-theme={preferences.theme}
      style={{
        background,
        color,
        colorScheme:
          preferences.theme === "light" || preferences.theme === "sepia"
            ? "light"
            : "dark",
      }}
    >
      <style>{`.reader-shell{min-height:90dvh;position:relative;border-radius:16px;overflow:hidden}.reader-toolbar{display:flex;align-items:center;gap:10px;padding:16px;border-bottom:1px solid #77718055;flex-wrap:wrap}.reader-toolbar button,.reader-toolbar a,.reader-controls button{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;min-width:44px;padding:8px 12px;border:1px solid #777180;border-radius:10px;background:transparent;color:inherit;cursor:pointer}.reader-toolbar button:focus-visible,.reader-controls button:focus-visible{outline:3px solid #b89af7;outline-offset:3px}.reader-title{flex:1;min-width:100px}.reader-panel{padding:20px;border-bottom:1px solid #777180;display:flex;flex-wrap:wrap;gap:20px}.reader-panel label{display:grid;gap:8px}.reader-panel select{background:#181820;color:#f5f3f8;padding:10px;border:1px solid #777180;border-radius:8px}.reader-panel ul{list-style:none;display:grid;gap:10px;width:100%;padding:0}.reader-panel li{display:flex;justify-content:space-between;gap:12px}.reader-panel button{color:inherit;text-align:left;text-decoration:underline;cursor:pointer;padding:8px;min-height:44px}.reader-viewport{height:calc(100dvh - 300px);min-height:400px;margin:0 auto}.reader-pdf{display:block;max-width:100%;margin:24px auto}.reader-controls{display:flex;justify-content:center;align-items:center;gap:16px;padding:20px;flex-wrap:wrap}.reader-message{padding:32px;text-align:center}.reader-toolbar select{max-width:140px;background:#181820;color:#f5f3f8;border:1px solid #777180;padding:10px;border-radius:8px}.reader-controls input{width:70px;background:transparent;border:1px solid #777180;padding:8px;color:inherit}.reader-status{font-size:12px;text-align:center;min-height:24px;padding:0 12px 12px}@media(max-width:600px){.reader-title{flex-basis:55%;font-size:14px}.reader-toolbar{gap:6px;padding:10px}.reader-viewport{height:calc(100dvh - 350px)}.reader-panel{padding:14px;gap:14px}}`}</style>
      {focusMode && (
        <button
          className="reader-show-controls"
          onClick={() => {
            setFocusMode(false);
            restoreControlsFocus();
          }}
        >
          {t.showControls}
        </button>
      )}
      <header className="reader-toolbar">
        <Link
          href={
            data ? `/${locale}/books/${data.book.slug}` : `/${locale}/catalog`
          }
          onClick={() => {
            void persist(true);
          }}
          aria-label={t.back}
        >
          <ArrowLeft size={18} />
        </Link>
        <strong className="reader-title" title={data?.book.title}>
          {data?.book.title ?? "KITAPHANA"}
        </strong>
        <button
          className="reader-tools-toggle"
          ref={toolsButton}
          aria-label={t.tools}
          aria-expanded={toolsOpen}
          aria-controls="reader-tools"
          onClick={() => setToolsOpen((value) => !value)}
        >
          <List size={18} />
        </button>
        <div
          id="reader-tools"
          className={`reader-tools ${toolsOpen ? "reader-tools-open" : ""}`}
        >
          <Link
            href={`/${locale}/library`}
            onClick={(event) => {
              previousControl.current = event.currentTarget;
              void persist(true);
            }}
          >
            {t.library}
          </Link>
          <button
            aria-label={t.focus}
            onClick={(event) => {
              previousControl.current = event.currentTarget;
              setFocusMode(true);
              setToolsOpen(false);
              setPanel(null);
              requestAnimationFrame(() => {
                if (file?.format === "EPUB")
                  viewer.current?.querySelector("iframe")?.focus();
                else
                  shell.current
                    ?.querySelector<HTMLDivElement>(".reader-pdf-scroll")
                    ?.focus();
              });
            }}
          >
            <Maximize size={18} />
          </button>
          <button
            aria-label={fullscreen ? t.exitFullscreen : t.fullscreen}
            title={fullscreen ? t.exitFullscreen : t.fullscreen}
            onClick={async () => {
              setToolsOpen(false);
              try {
                if (document.fullscreenElement) await document.exitFullscreen();
                else if (shell.current?.requestFullscreen)
                  await shell.current.requestFullscreen();
                else setSaveState(t.fullscreenError);
              } catch {
                setSaveState(t.fullscreenError);
              }
            }}
          >
            {fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
          </button>
          {data && data.files.length > 1 && (
            <select
              aria-label={t.format}
              value={fileId}
              onChange={async (event) => {
                const id = event.target.value;
                if (id === fileId) return;
                setToolsOpen(false);
                await persist();
                if (dirty.current || blocked.current) return;
                position.current = null;
                setPage(1);
                setError("");
                setChapters([]);
                setLoadedFileId("");
                setFileId(id);
              }}
            >
              {data.files.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.format}
                </option>
              ))}
            </select>
          )}
          {(file?.format === "EPUB" || chapters.length > 0) && (
            <button
              disabled={!ready || Boolean(conflict) || sessionChanged}
              onClick={() => togglePanel("contents")}
              aria-label={t.contents}
              aria-expanded={panel === "contents"}
            >
              <List size={18} />
            </button>
          )}
          <button
            onClick={() => togglePanel("bookmarks")}
            aria-label={t.bookmarks}
            aria-expanded={panel === "bookmarks"}
          >
            <BookmarkPlus size={18} />
          </button>
          <button
            onClick={() => togglePanel("settings")}
            aria-label={t.settings}
            aria-expanded={panel === "settings"}
          >
            <Settings2 size={18} />
          </button>
        </div>
      </header>
      {panel && (
        <div
          className={`reader-panel ${panel === "contents" ? "reader-toc" : ""}`}
          ref={panelElement}
          role="region"
          aria-label={t[panel]}
          tabIndex={-1}
        >
          <h2>{t[panel]}</h2>
          <button
            aria-label={t.close}
            onClick={() => {
              setPanel(null);
              restoreControlsFocus();
            }}
          >
            <X size={18} />
          </button>
          {panel === "settings" && (
            <>
              <label>
                {t.settings}
                <select
                  value={preferences.theme}
                  onChange={(event) =>
                    setPreferences({
                      ...preferences,
                      theme: event.target.value as Preferences["theme"],
                    })
                  }
                >
                  {(["dark", "light", "sepia", "oled"] as const).map(
                    (theme) => (
                      <option value={theme} key={theme}>
                        {t[theme]}
                      </option>
                    ),
                  )}
                </select>
              </label>
              {file?.format === "EPUB" && (
                <>
                  <label>
                    {t.font}: {preferences.size}
                    <input
                      type="range"
                      min="14"
                      max="32"
                      value={preferences.size}
                      onChange={(event) =>
                        setPreferences({
                          ...preferences,
                          size: Number(event.target.value),
                        })
                      }
                    />
                  </label>
                  <label>
                    {t.typeface}
                    <select
                      value={preferences.family}
                      onChange={(event) =>
                        setPreferences({
                          ...preferences,
                          family: event.target.value as Preferences["family"],
                        })
                      }
                    >
                      <option value="serif">{t.serif}</option>
                      <option value="sans-serif">{t.sans}</option>
                    </select>
                  </label>
                  <label>
                    {t.line}: {preferences.line}
                    <input
                      type="range"
                      min="1.2"
                      max="2.4"
                      step="0.05"
                      value={preferences.line}
                      onChange={(event) =>
                        setPreferences({
                          ...preferences,
                          line: Number(event.target.value),
                        })
                      }
                    />
                  </label>
                </>
              )}
              {file?.format === "EPUB" && (
                <label>
                  {t.width}: {preferences.width}
                  <input
                    type="range"
                    min="320"
                    max="1100"
                    step="20"
                    value={preferences.width}
                    onChange={(event) =>
                      setPreferences({
                        ...preferences,
                        width: Number(event.target.value),
                      })
                    }
                  />
                </label>
              )}
              {file?.format === "PDF" && (
                <>
                  <label>
                    <input
                      type="checkbox"
                      checked={preferences.originalPdfColors}
                      onChange={(event) =>
                        setPreferences({
                          ...preferences,
                          originalPdfColors: event.target.checked,
                        })
                      }
                    />
                    {t.originalPdfColors}
                  </label>
                  <label>
                    {t.zoom}:{" "}
                    {pdfZoom === null
                      ? `${t.fitWidth} (${pdfFit}%)`
                      : `${pdfZoom}%`}
                    <input
                      type="range"
                      aria-label={t.zoom}
                      min="25"
                      max="250"
                      step="5"
                      value={pdfZoom ?? Math.max(25, Math.min(250, pdfFit))}
                      onChange={(event) =>
                        setPdfZoom(Number(event.target.value))
                      }
                    />
                    <button
                      onClick={() => setPdfZoom(null)}
                      aria-pressed={pdfZoom === null}
                    >
                      {t.fitWidth}
                    </button>
                  </label>
                </>
              )}
            </>
          )}
          {panel === "contents" && (
            <ul>
              {chapters.map((chapter) => (
                <li
                  key={chapter.id}
                  style={{ paddingInlineStart: chapter.depth * 16 }}
                >
                  <button
                    disabled={!ready || Boolean(conflict) || sessionChanged}
                    onClick={() => {
                      if (!ready || blocked.current) return;
                      invalidateReflow();
                      if (file?.format === "PDF" && chapter.pdfPage)
                        setPage(chapter.pdfPage);
                      else void rendition.current?.display(chapter.href);
                      setPanel(null);
                      restoreControlsFocus();
                    }}
                  >
                    {chapter.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {panel === "bookmarks" && (
            <>
              <button
                disabled={
                  !ready ||
                  Boolean(conflict) ||
                  sessionChanged ||
                  bookmarkSaving
                }
                aria-busy={bookmarkSaving}
                onClick={() => {
                  void addBookmark();
                }}
              >
                {t.bookmark}
              </button>
              <ul>
                {marks
                  .filter((mark) => mark.bookFileId === fileId)
                  .map((mark) => (
                    <li key={mark.id}>
                      <button
                        disabled={!ready || Boolean(conflict) || sessionChanged}
                        onClick={() => {
                          if (!ready || blocked.current) return;
                          invalidateReflow();
                          if (mark.epubCfi)
                            void rendition.current?.display(mark.epubCfi);
                          else if (mark.pdfPage) setPage(mark.pdfPage);
                          setPanel(null);
                        }}
                      >
                        {mark.label}
                      </button>
                      <button
                        aria-label={`${t.remove}: ${mark.label}`}
                        onClick={() => {
                          void deleteBookmark(mark.id);
                        }}
                      >
                        {t.remove}
                      </button>
                    </li>
                  ))}
              </ul>
              {!marks.some((mark) => mark.bookFileId === fileId) && (
                <p>{t.empty}</p>
              )}
            </>
          )}
        </div>
      )}
      {error ? (
        <div role="alert" className="reader-message">
          <p>{error}</p>
          {unauthorized && (
            <Link
              href={`/${locale}/login?next=${encodeURIComponent(`/${locale}/read/${bookId}`)}`}
            >
              {t.login}
            </Link>
          )}
        </div>
      ) : (
        !ready && (
          <p role="status" className="reader-message">
            {t.loading}
          </p>
        )
      )}
      <div
        ref={viewer}
        className="reader-viewport"
        inert={Boolean(conflict) || sessionChanged}
        style={{
          maxWidth: preferences.width,
          display: file?.format === "EPUB" ? "block" : "none",
        }}
      />
      {file?.format === "PDF" && ready && pdfDocument && (
        <div inert={Boolean(conflict) || sessionChanged}>
          <PdfPage
            document={pdfDocument}
            page={page}
            zoom={pdfZoom}
            background={preferences.originalPdfColors ? "#ffffff" : background}
            foreground={preferences.originalPdfColors ? "#000000" : color}
            originalColors={preferences.originalPdfColors}
            onFitZoom={setPdfFit}
            label={`${data?.book.title} — ${t.page} ${page}`}
            textLabel={
              locale === "ru"
                ? "Текст текущей страницы"
                : locale === "en"
                  ? "Current page text"
                  : "Ағымдағы беттің мәтіні"
            }
            noText={
              locale === "ru"
                ? "Эта страница не содержит текстового слоя. Для сканов требуется OCR."
                : locale === "en"
                  ? "This page has no text layer. Scans require OCR."
                  : "Бұл бетте мәтін қабаты жоқ. Сканерленген беттерге мәтінді тану қажет."
            }
            onError={pdfError}
          />
        </div>
      )}
      {ready && (
        <nav className="reader-controls" aria-label={t.contents}>
          {file?.format === "EPUB" && (
            <button
              disabled={
                chapterIndex <= 0 || Boolean(conflict) || sessionChanged
              }
              onClick={() => changeChapter(-1)}
            >
              {t.previousChapter}
            </button>
          )}
          <button
            onClick={() => turn(-1)}
            disabled={
              Boolean(conflict) ||
              sessionChanged ||
              (file?.format === "PDF" && page <= 1)
            }
          >
            <ChevronLeft size={18} />
            {t.previous}
          </button>
          {file?.format === "PDF" && (
            <label>
              {t.page}{" "}
              <input
                type="number"
                min="1"
                max={pageCount}
                value={page}
                onChange={(event) =>
                  setPage(
                    Math.max(
                      1,
                      Math.min(pageCount, Number(event.target.value) || 1),
                    ),
                  )
                }
              />{" "}
              / {pageCount}
            </label>
          )}
          <button
            onClick={() => turn(1)}
            disabled={
              Boolean(conflict) ||
              sessionChanged ||
              (file?.format === "PDF" && page >= pageCount)
            }
          >
            {t.next}
            <ChevronRight size={18} />
          </button>
          {file?.format === "EPUB" && (
            <button
              disabled={
                chapterIndex < 0 ||
                chapterIndex >= chapters.length - 1 ||
                Boolean(conflict) ||
                sessionChanged
              }
              onClick={() => changeChapter(1)}
            >
              {t.nextChapter}
            </button>
          )}
        </nav>
      )}
      {ready && (
        <div className="reader-progress">
          <span>
            {currentChapter
              ? `${t.chapter}: ${currentChapter}`
              : data?.book.title}
          </span>
          <span>{Math.round(percent)}%</span>
          <progress
            max={100}
            value={percent}
            aria-label={
              locale === "ru"
                ? "Прогресс чтения"
                : locale === "en"
                  ? "Reading progress"
                  : "Оқу барысы"
            }
          />
        </div>
      )}
      <p className="reader-status" aria-live="polite">
        {saveState}
        {saveState === t.saveError && (
          <button
            onClick={() => {
              if (retryAction.current) void retryAction.current();
              else void persist();
            }}
          >
            {t.retry}
          </button>
        )}
      </p>
      {conflict && (
        <div role="alert" className="reader-conflict">
          <p>{t.conflict}</p>
          <button
            onClick={() => {
              void resolveConflict(false);
            }}
          >
            {t.useSaved}
          </button>
          <button
            onClick={() => {
              void resolveConflict(true);
            }}
          >
            {t.keepLocal}
          </button>
        </div>
      )}
      {sessionChanged && (
        <div role="alert" className="reader-conflict">
          <p>{t.sessionChanged}</p>
          <Link
            href={`/${locale}/login?next=${encodeURIComponent(`/${locale}/read/${bookId}`)}`}
          >
            {t.login}
          </Link>
        </div>
      )}
      {localWarning && (
        <p role="alert" className="reader-device-warning">
          {t.localWarning}
        </p>
      )}
    </section>
  );
}
