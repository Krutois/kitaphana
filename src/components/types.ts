export interface Author {
  id: string;
  slug: string;
  name: string;
  biography?: string | null;
  portraitUrl?: string | null;
  books?: Book[];
}
export interface Genre {
  id: string;
  slug: string;
  name: string;
  nameRu?: string | null;
  nameEn?: string | null;
  description?: string | null;
}
export interface Book {
  officialAccessLinks?: {
    url: string;
    label: string;
    kind: "READ" | "BUY";
  }[];
  poetryCollection?: {
    authorName?: string;
    sourceEdition?: string;
    selection?: boolean;
    completeAgainstEdition?: boolean;
    verifiedPoemCount?: number;
    poems: {
      title: string;
      href: string;
      position: number;
      sourceUrl?: string;
      legacyBookId?: string;
      legacySlug?: string;
    }[];
  };
  poetryMembership?: {
    collectionBookId: string;
    collectionSlug: string;
    sectionHref: string;
    position: number;
  };
  id: string;
  slug: string;
  title: string;
  description: string;
  isbn?: string | null;
  publicationYear?: number | null;
  publisher?: string | null;
  languageCode: string;
  coverUrl?: string | null;
  pageCount?: number | null;
  readingAvailability: string;
  createdAt?: string;
  authors: Author[];
  genres: Genre[];
  rating?: number | null;
  reviewCount?: number;
  files?: { id: string; format: string; mimeType: string; fileSize: number }[];
  sources?: BookSource[];
  rights?: BookRights[];
}
export interface BookSource {
  edition?: string;
  sourceLabel?: string;
  id?: string;
  provider: string;
  externalId: string;
  sourceUrl: string;
  metadataLicense?: string | null;
}
export interface BookRights {
  id?: string;
  status: string;
  license: string;
  licenseUrl?: string | null;
  jurisdiction: string;
  evidenceUrl?: string | null;
  notes?: string | null;
  checkedAt?: string | null;
}
export function canReadBook(
  book: Pick<Book, "readingAvailability" | "files">,
): boolean {
  return (
    book.readingAvailability === "AVAILABLE" && Boolean(book.files?.length)
  );
}
export interface Collection {
  id: string;
  slug: string;
  title: string;
  description: string;
  coverUrl?: string | null;
  bookCount?: number;
  books?: Book[];
}
export interface Profile {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  role: string;
  preferredLocale: string;
  theme?: string;
  readingGoal?: number;
  statistics?: Record<string, number>;
  readingHistory?: {
    book: Book;
    progressPercent: number;
    lastReadAt: string;
  }[];
}
export interface LibraryItem {
  id: string;
  bookId: string;
  status: string;
  book: Book;
  progress?: { progressPercent: number } | null;
  updatedAt?: string;
}
export interface ApiResult<T> {
  data: T;
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}
