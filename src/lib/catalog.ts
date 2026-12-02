import { Prisma } from "@prisma/client";
import { db } from "./db";
import { officialAccessLinks } from "./official-access";
export const visibleCatalogWhere: Prisma.BookWhereInput = {
  visibility: "PUBLISHED",
  OR: [
    {
      sources: {
        some: {
          rawMetadata: { path: ["workType"], equals: "poetry_collection" },
        },
      },
    },
    {
      sources: {
        none: { rawMetadata: { path: ["workType"], equals: "poem" } },
      },
    },
  ],
};
const readablePublicFileWhere = {
  rightsStatus: "AUTHORIZED",
  accessPolicy: "AUTHENTICATED",
  OR: [{ rights: { is: null } }, { rights: { is: { status: "AUTHORIZED" } } }],
} satisfies Prisma.BookFileWhereInput;

export const bookInclude = {
  sources: {
    select: {
      id: true,
      provider: true,
      externalId: true,
      sourceUrl: true,
      metadataLicense: true,
      fetchedAt: true,
      rawMetadata: true,
    },
  },
  rights: {
    select: {
      id: true,
      status: true,
      license: true,
      licenseUrl: true,
      jurisdiction: true,
      evidenceUrl: true,
      notes: true,
      checkedAt: true,
      bookFileId: true,
      sourceId: true,
    },
  },
  authors: {
    include: { author: true },
    orderBy: { sortOrder: "asc" as const },
  },
  genres: { include: { genre: true } },
  files: {
    orderBy: { uploadedAt: "desc" as const },
    where: readablePublicFileWhere,
    select: { id: true, format: true, mimeType: true, fileSize: true },
  },
  reviews: { where: { status: "APPROVED" as const }, select: { rating: true } },
  _count: { select: { library: true, favorites: true } },
} satisfies Prisma.BookInclude;
type FullBook = Prisma.BookGetPayload<{ include: typeof bookInclude }>;
export function serializeBook(book: FullBook) {
  const { reviews, _count, authors, genres, sources, ...rest } = book;
  const poetry = sources
    .map(
      (source) =>
        (source.rawMetadata as Prisma.JsonObject | null)?.poetryCollection,
    )
    .find((value) => value && typeof value === "object") as
    Prisma.JsonObject | undefined;
  return {
    ...rest,
    officialAccessLinks: [
      ...new Map(
        sources
          .flatMap((source) => officialAccessLinks(source.rawMetadata))
          .map((link) => [link.url, link]),
      ).values(),
    ],
    poetryCollection: poetry
      ? {
          authorName: poetry.authorName,
          sourceEdition: poetry.sourceEdition,
          selection: poetry.selection,
          completeAgainstEdition: poetry.completeAgainstEdition,
          verifiedPoemCount: poetry.verifiedPoemCount,
          poems: Array.isArray(poetry.poems)
            ? poetry.poems.map((value) => {
                const poem = value as Prisma.JsonObject;
                return {
                  title: poem.title,
                  href: poem.href,
                  position: poem.position,
                  sourceUrl: poem.sourceUrl,
                  legacyBookId: poem.legacyBookId,
                  legacySlug: poem.legacySlug,
                };
              })
            : [],
        }
      : undefined,
    poetryMembership: sources
      .map(
        (source) =>
          (source.rawMetadata as Prisma.JsonObject | null)?.poetryMembership,
      )
      .find((value) => value && typeof value === "object") as
      Prisma.JsonObject | undefined,
    sources: sources.map(({ rawMetadata, ...source }) => {
      const metadata = rawMetadata as Prisma.JsonObject | null;
      const validation = metadata?.fullBookValidation as
        Prisma.JsonObject | undefined;
      return {
        ...source,
        sourceLabel: source.sourceUrl.startsWith("https://standardebooks.org/")
          ? "Standard Ebooks"
          : source.provider === "OPEN_LICENSED"
            ? typeof metadata?.sourceDisplayName === "string"
              ? metadata.sourceDisplayName.slice(0, 100)
              : new URL(source.sourceUrl).hostname
            : undefined,
        edition:
          typeof validation?.sourceEdition === "string"
            ? validation.sourceEdition
            : undefined,
      };
    }),
    authors: authors.map(({ author }) => author),
    genres: genres.map(({ genre }) => genre),
    readingAvailability:
      book.readingAvailability === "AVAILABLE" && book.files.length > 0
        ? "AVAILABLE"
        : "METADATA_ONLY",
    files: book.readingAvailability === "AVAILABLE" ? book.files : [],
    rating: reviews.length
      ? reviews.reduce((total, review) => total + review.rating, 0) /
        reviews.length
      : null,
    reviewCount: reviews.length,
    popularity: _count.library + _count.favorites,
  };
}
export type BookView = ReturnType<typeof serializeBook>;
export type CatalogQuery = {
  shelf?: string;
  workType?: string;
  period?: string;
  q?: string;
  genre?: string;
  language?: string;
  availability?: string;
  year?: string;
  sort?: string;
  page?: number | string;
  pageSize?: number | string;
};
// A proof belongs to one immutable file, not merely to a bibliographic card.
// Revocation, deletion or a checksum change immediately removes eligibility.
export async function verifiedFullBookIds(
  workTypes: readonly string[] = [
    "novel",
    "novella",
    "short-story-collection",
    "nonfiction",
    "poetry_collection",
  ],
) {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT b.id
    FROM "Book" b
    JOIN "BookSource" s ON s."bookId" = b.id
    JOIN "BookFile" f ON f."bookId" = b.id
    JOIN "BookRights" r ON r."bookFileId" = f.id
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(s."rawMetadata" #> '{fullBookValidation,files}') = 'array'
        THEN s."rawMetadata" #> '{fullBookValidation,files}' ELSE '[]'::jsonb END
    ) proof
    WHERE b.visibility = 'PUBLISHED' AND b."sampleContent" = false
      AND b."readingAvailability" = 'AVAILABLE'
      AND f."rightsStatus" = 'AUTHORIZED' AND f."accessPolicy" = 'AUTHENTICATED'
      AND r.status = 'AUTHORIZED'
      AND s."rawMetadata" #>> '{fullBookValidation,status}' = 'FULLY_READABLE'
      AND s."rawMetadata" #>> '{fullBookValidation,complete}' = 'true'
      AND s."rawMetadata" #>> '{fullBookValidation,workType}' IN (${Prisma.join(workTypes)})
      AND s."rawMetadata" #>> '{fullBookValidation,textLanguage}' = b."languageCode"
      AND proof ->> 'bookFileId' = f.id::text
      AND proof ->> 'sha256' = f.checksum
  `;
  return rows.map((row) => row.id);
}
async function catalogShelfWhere(shelf?: string, workType?: string) {
  if (shelf === "reading") {
    const workTypes: Record<string, readonly string[]> = {
      prose: ["novel", "novella", "short-story-collection", "nonfiction"],
      fiction: ["novel", "novella", "short-story-collection"],
      novel: ["novel"],
      novella: ["novella"],
      nonfiction: ["nonfiction"],
    };
    return {
      readingAvailability: "AVAILABLE",
      files: { some: readablePublicFileWhere },
      sampleContent: false,
      id: {
        in: await verifiedFullBookIds(
          workType && Object.hasOwn(workTypes, workType)
            ? workTypes[workType]
            : undefined,
        ),
      },
    } satisfies Prisma.BookWhereInput;
  }
  if (shelf === "poetry") {
    return {
      id: { in: await verifiedFullBookIds(["poetry_collection"]) },
    } satisfies Prisma.BookWhereInput;
  }
  return {};
}
export async function getBooks(query: CatalogQuery = {}) {
  const page = Math.floor(
    Math.max(1, Math.min(10000, Number(query.page) || 1)),
  );
  const pageSize = Math.floor(
    Math.max(1, Math.min(48, Number(query.pageSize) || 12)),
  );
  const where: Prisma.BookWhereInput = { visibility: "PUBLISHED" };
  const constraints: Prisma.BookWhereInput[] = [
    visibleCatalogWhere,
    await catalogShelfWhere(query.shelf, query.workType),
  ];
  if (query.period === "contemporary") {
    constraints.push({
      sources: {
        some: {
          AND: [
            {
              rawMetadata: { path: ["contemporary", "verified"], equals: true },
            },
            {
              OR: [
                {
                  rawMetadata: {
                    path: ["contemporary", "originalPublicationYear"],
                    gte: 1991,
                    lte: new Date().getUTCFullYear(),
                  },
                },
                {
                  rawMetadata: {
                    path: ["contemporary", "workVerified"],
                    equals: true,
                  },
                },
              ],
            },
          ],
        },
      },
    });
  }
  if (query.q) {
    const pattern = "%" + query.q.replace(/[\\%_]/g, "\\$&") + "%";
    const poemHits = await db.$queryRaw<{ bookId: string }[]>`
      SELECT DISTINCT s."bookId" FROM "BookSource" s
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s."rawMetadata" #> '{poetryCollection,poems}')='array' THEN s."rawMetadata" #> '{poetryCollection,poems}' ELSE '[]'::jsonb END) poem
      WHERE s."rawMetadata" ->> 'workType'='poetry_collection' AND (poem ->> 'title' ILIKE ${pattern} OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(poem -> 'aliases')='array' THEN poem -> 'aliases' ELSE '[]'::jsonb END) alias WHERE alias ->> 'title' ILIKE ${pattern}
      ))`;
    where.OR = [
      { id: { in: poemHits.map((hit) => hit.bookId) } },
      { title: { contains: query.q, mode: "insensitive" } },
      { description: { contains: query.q, mode: "insensitive" } },
      { isbn: { contains: query.q, mode: "insensitive" } },
      {
        authors: {
          some: {
            author: { name: { contains: query.q, mode: "insensitive" } },
          },
        },
      },
    ];
  }
  if (query.genre) where.genres = { some: { genre: { slug: query.genre } } };
  if (query.language) where.languageCode = query.language;
  if (query.availability === "AVAILABLE") {
    where.readingAvailability = "AVAILABLE";
    where.files = { some: readablePublicFileWhere };
  } else if (query.availability === "METADATA_ONLY") {
    constraints.push({
      OR: [
        { readingAvailability: "METADATA_ONLY" },
        { files: { none: readablePublicFileWhere } },
      ],
    });
  }
  if (constraints.length) where.AND = constraints;
  if (query.year && /^\d{1,4}$/.test(query.year))
    where.publicationYear = Number(query.year);
  const orderBy: Prisma.BookOrderByWithRelationInput[] =
    query.sort === "title"
      ? [{ title: "asc" }, { id: "asc" }]
      : query.sort === "popular"
        ? [{ library: { _count: "desc" } }, { id: "asc" }]
        : [{ createdAt: "desc" }, { id: "asc" }];
  if (query.sort === "rating") {
    const [total, ratedCount] = await db.$transaction([
      db.book.count({ where }),
      db.book.count({
        where: { AND: [where, { reviews: { some: { status: "APPROVED" } } }] },
      }),
    ]);
    const offset = (page - 1) * pageSize;
    const ranked =
      offset < ratedCount
        ? await db.review.groupBy({
            by: ["bookId"],
            where: { status: "APPROVED", book: where },
            _avg: { rating: true },
            orderBy: [{ _avg: { rating: "desc" } }, { bookId: "asc" }],
            skip: offset,
            take: Math.min(pageSize, ratedCount - offset),
          })
        : [];
    const tail =
      ranked.length < pageSize
        ? await db.book.findMany({
            where: {
              AND: [where, { reviews: { none: { status: "APPROVED" } } }],
            },
            orderBy: { id: "asc" },
            skip: Math.max(0, offset - ratedCount),
            take: pageSize - ranked.length,
            select: { id: true },
          })
        : [];
    const slice = [
      ...ranked.map((review) => review.bookId),
      ...tail.map((book) => book.id),
    ];
    const rows = await db.book.findMany({
      where: { id: { in: slice } },
      include: bookInclude,
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return {
      data: slice.map((id) => serializeBook(byId.get(id)!)),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }
  if (
    query.shelf === "reading" &&
    !query.language &&
    (!query.sort || query.sort === "newest")
  ) {
    return db.$transaction(async (tx) => {
      const kazakhWhere: Prisma.BookWhereInput = {
        AND: [where, { languageCode: "kk" }],
      };
      const otherWhere: Prisma.BookWhereInput = {
        AND: [where, { languageCode: { not: "kk" } }],
      };
      const [total, kazakhCount] = await Promise.all([
        tx.book.count({ where }),
        tx.book.count({ where: kazakhWhere }),
      ]);
      const offset = (page - 1) * pageSize;
      const firstSize = Math.min(pageSize, Math.max(0, kazakhCount - offset));
      const [first, rest] = await Promise.all([
        firstSize
          ? tx.book.findMany({
              where: kazakhWhere,
              include: bookInclude,
              orderBy,
              skip: offset,
              take: firstSize,
            })
          : Promise.resolve([]),
        firstSize < pageSize
          ? tx.book.findMany({
              where: otherWhere,
              include: bookInclude,
              orderBy,
              skip: Math.max(0, offset - kazakhCount),
              take: pageSize - firstSize,
            })
          : Promise.resolve([]),
      ]);
      return {
        data: [...first, ...rest].map(serializeBook),
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.ceil(total / pageSize),
        },
      };
    });
  }
  const [total, rows] = await db.$transaction([
    db.book.count({ where }),
    db.book.findMany({
      where,
      include: bookInclude,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return {
    data: rows.map(serializeBook),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
}
export async function getBookBySlug(slug: string) {
  const book = await db.book.findFirst({
    where: { slug, visibility: "PUBLISHED" },
    include: bookInclude,
  });
  return book ? serializeBook(book) : null;
}
export async function getBookById(id: string) {
  const book = await db.book.findFirst({
    where: { id, visibility: "PUBLISHED" },
    include: bookInclude,
  });
  return book ? serializeBook(book) : null;
}
export async function getGenres() {
  return db.genre.findMany({ orderBy: { name: "asc" } });
}
export async function getCatalogLanguages(shelf?: string) {
  return (
    await db.book.findMany({
      where: { AND: [visibleCatalogWhere, await catalogShelfWhere(shelf)] },
      select: { languageCode: true },
      distinct: ["languageCode"],
      orderBy: { languageCode: "asc" },
    })
  ).map((book) => book.languageCode);
}
const boundedPage = (value: number) =>
  Number.isSafeInteger(value) && value > 0 ? Math.min(value, 1000000) : 1;
const boundedSize = (value: number) =>
  Number.isSafeInteger(value) && value > 0 ? Math.min(value, 48) : 24;
export async function getAuthors(page = 1, pageSize = 48) {
  return db.author.findMany({
    where: { books: { some: { book: visibleCatalogWhere } } },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip: (boundedPage(page) - 1) * boundedSize(pageSize),
    take: boundedSize(pageSize),
    include: {
      _count: {
        select: { books: { where: { book: visibleCatalogWhere } } },
      },
    },
  });
}
export async function getAuthorBySlug(slug: string, page = 1, pageSize = 24) {
  const author = await db.author.findUnique({
    where: { slug },
    include: {
      _count: {
        select: { books: { where: { book: visibleCatalogWhere } } },
      },
      books: {
        where: { book: visibleCatalogWhere },
        include: { book: { include: bookInclude } },
        orderBy: [{ sortOrder: "asc" }, { bookId: "asc" }],
        skip: (boundedPage(page) - 1) * boundedSize(pageSize),
        take: boundedSize(pageSize),
      },
    },
  });
  return author
    ? {
        ...author,
        bookCount: author._count.books,
        books: author.books.map(({ book }) => serializeBook(book)),
      }
    : null;
}
export async function getFeaturedAuthors() {
  const ids = await verifiedFullBookIds();
  const include = {
    _count: { select: { books: { where: { book: visibleCatalogWhere } } } },
  } satisfies Prisma.AuthorInclude;
  const kazakh = await db.author.findMany({
    where: {
      books: { some: { book: { id: { in: ids }, languageCode: "kk" } } },
    },
    include,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: 4,
  });
  const other = await db.author.findMany({
    where: {
      id: { notIn: kazakh.map((author) => author.id) },
      books: { some: { book: { id: { in: ids } } } },
    },
    include,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: 4 - kazakh.length,
  });
  return [...kazakh, ...other];
}
export async function getCollections(page = 1, pageSize = 24) {
  const rows = await db.collection.findMany({
    where: { published: true },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    skip: (boundedPage(page) - 1) * boundedSize(pageSize),
    take: boundedSize(pageSize),
    include: {
      _count: {
        select: { books: { where: { book: visibleCatalogWhere } } },
      },
      books: {
        where: { book: visibleCatalogWhere },
        orderBy: [{ sortOrder: "asc" }, { bookId: "asc" }],
        take: 6,
        include: { book: { include: bookInclude } },
      },
    },
  });
  return rows.map((collection) => ({
    ...collection,
    bookCount: collection._count.books,
    books: collection.books.map(({ book }) => serializeBook(book)),
  }));
}
export async function getCollectionBySlug(
  slug: string,
  page = 1,
  pageSize = 24,
) {
  const collection = await db.collection.findFirst({
    where: { slug, published: true },
    include: {
      _count: {
        select: { books: { where: { book: visibleCatalogWhere } } },
      },
      books: {
        where: { book: visibleCatalogWhere },
        orderBy: [{ sortOrder: "asc" }, { bookId: "asc" }],
        skip: (boundedPage(page) - 1) * boundedSize(pageSize),
        take: boundedSize(pageSize),
        include: { book: { include: bookInclude } },
      },
    },
  });
  return collection
    ? {
        ...collection,
        bookCount: collection._count.books,
        books: collection.books.map(({ book }) => serializeBook(book)),
      }
    : null;
}
export async function getAuthorCount() {
  return db.author.count({
    where: { books: { some: { book: visibleCatalogWhere } } },
  });
}
export async function getCollectionCount() {
  return db.collection.count({ where: { published: true } });
}
