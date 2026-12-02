export type ReadingPosition = {
  bookFileId: string;
  locationType: "EPUB_CFI" | "PDF_PAGE";
  epubCfi?: string;
  pdfPage?: number;
  pdfPageOffset?: number;
  progressPercent: number;
};

export type ReadingDraft = {
  id: string;
  position: ReadingPosition;
  expectedUpdatedAt: string | null;
  changedAt: number;
};

const memory = new Map<string, ReadingDraft>();
const key = (userId: string, bookId: string) =>
  `kitaphana-reading-draft:${userId}:${bookId}:`;

export function cleanPosition(value: ReadingPosition): ReadingPosition {
  return {
    bookFileId: value.bookFileId,
    locationType: value.locationType,
    ...(value.locationType === "EPUB_CFI"
      ? { epubCfi: value.epubCfi }
      : {
          pdfPage: value.pdfPage,
          ...(typeof value.pdfPageOffset === "number"
            ? { pdfPageOffset: value.pdfPageOffset }
            : {}),
        }),
    progressPercent: value.progressPercent,
  };
}

export function samePosition(
  a: ReadingPosition | null,
  b: ReadingPosition | null,
) {
  return Boolean(
    a &&
    b &&
    a.bookFileId === b.bookFileId &&
    a.locationType === b.locationType &&
    a.epubCfi === b.epubCfi &&
    a.pdfPage === b.pdfPage &&
    (a.pdfPageOffset ?? 0) === (b.pdfPageOffset ?? 0),
  );
}

function validDraft(value: unknown): value is ReadingDraft {
  if (!value || typeof value !== "object") return false;
  const draft = value as Partial<ReadingDraft>;
  const position = draft.position;
  return (
    typeof draft.id === "string" &&
    typeof draft.changedAt === "number" &&
    Number.isFinite(draft.changedAt) &&
    (draft.expectedUpdatedAt === null ||
      (typeof draft.expectedUpdatedAt === "string" &&
        Number.isFinite(Date.parse(draft.expectedUpdatedAt)))) &&
    Boolean(
      position &&
      typeof position.bookFileId === "string" &&
      Number.isFinite(position.progressPercent) &&
      position.progressPercent >= 0 &&
      position.progressPercent <= 100 &&
      (position.locationType === "EPUB_CFI"
        ? typeof position.epubCfi === "string" &&
          position.epubCfi.length <= 4000 &&
          position.epubCfi.startsWith("epubcfi(") &&
          position.epubCfi.endsWith(")")
        : position.locationType === "PDF_PAGE" &&
          Number.isSafeInteger(position.pdfPage) &&
          position.pdfPage! > 0 &&
          position.pdfPage! <= 100000 &&
          (position.pdfPageOffset === undefined ||
            (Number.isFinite(position.pdfPageOffset) &&
              position.pdfPageOffset >= 0 &&
              position.pdfPageOffset <= 1))),
    )
  );
}

export function readDrafts(userId: string, bookId: string): ReadingDraft[] {
  const prefix = key(userId, bookId);
  const found = new Map<string, ReadingDraft>();
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const storageKey = localStorage.key(index);
      if (!storageKey?.startsWith(prefix)) continue;
      const raw = localStorage.getItem(storageKey);
      if (!raw || raw.length > 100_000) continue;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (validDraft(parsed)) found.set(storageKey, parsed);
      } catch {
        /* A corrupt draft cannot prevent other drafts from recovery. */
      }
    }
  } catch {
    /* Memory remains available when device storage is disabled. */
  }
  for (const [storageKey, draft] of memory)
    if (storageKey.startsWith(prefix)) found.set(storageKey, draft);
  return [...found.values()].sort((a, b) => b.changedAt - a.changedAt);
}

export function saveDraft(
  userId: string,
  bookId: string,
  draft: ReadingDraft,
  previous?: ReadingDraft | null,
): boolean {
  // Separate atomic keys keep two reading tabs from overwriting each other's drafts.
  const storageKey = key(userId, bookId) + draft.id;
  try {
    localStorage.setItem(storageKey, JSON.stringify(draft));
    memory.delete(storageKey);
    if (previous && previous.id !== draft.id)
      removeDraft(userId, bookId, previous);
    return true;
  } catch {
    memory.set(storageKey, draft);
    return false;
  }
}

export function removeDraft(
  userId: string,
  bookId: string,
  draft: ReadingDraft,
) {
  const storageKey = key(userId, bookId) + draft.id;
  memory.delete(storageKey);
  try {
    localStorage.removeItem(storageKey);
  } catch {
    /* Storage may be disabled. */
  }
}
