import "dotenv/config";
import { db } from "../src/lib/db";
import { verifiedFullBookIds, visibleCatalogWhere } from "../src/lib/catalog";

async function main() {
  const verifiedIds = new Set(await verifiedFullBookIds());
  const sources = await db.bookSource.findMany({
    where: {
      provider: "KAZAKH_VERIFIED",
      book: { AND: [visibleCatalogWhere, { languageCode: "kk" }] },
    },
    orderBy: { externalId: "asc" },
    select: {
      bookId: true,
      externalId: true,
      rawMetadata: true,
      book: {
        select: {
          title: true,
          files: {
            where: {
              rightsStatus: "AUTHORIZED",
              rights: { status: "AUTHORIZED" },
            },
            select: { id: true },
            take: 1,
          },
        },
      },
    },
  });
  if (!sources.length) throw new Error("Import verified Kazakh records first");
  const ordered = [
    ...new Map(sources.map((source) => [source.bookId, source])).values(),
  ].sort(
    (a, b) =>
      Number(verifiedIds.has(b.bookId)) - Number(verifiedIds.has(a.bookId)) ||
      a.book.title.localeCompare(b.book.title, "kk"),
  );
  const labels = {
    classics: ["Қазақ классикасы", "Казахская классика", "Kazakh classics"],
    novels: ["Романдар", "Романы", "Novels"],
    stories: ["Әңгімелер", "Рассказы", "Stories"],
    poetry: ["Поэзия", "Поэзия", "Poetry"],
    history: [
      "Тарихи шығармалар",
      "Исторические произведения",
      "Historical works",
    ],
    children: [
      "Балалар әдебиеті",
      "Детская литература",
      "Children's literature",
    ],
    philosophy: ["Философия", "Философия", "Philosophy"],
  };
  await db.$transaction(
    async (tx) => {
      const collection = await tx.collection.upsert({
        where: { slug: "kazakh-literature" },
        create: {
          slug: "kazakh-literature",
          title: "Қазақ әдебиеті",
          description: "Дереккөздері тексерілген қазақ тіліндегі шығармалар.",
          published: true,
        },
        update: { published: true },
      });
      const genreIds = new Map<string, string>();
      for (const [key, [name, nameRu, nameEn]] of Object.entries(labels)) {
        const genre = await tx.genre.upsert({
          where: { slug: `kazakh-${key}` },
          create: { slug: `kazakh-${key}`, name, nameRu, nameEn },
          update: { name, nameRu, nameEn },
        });
        genreIds.set(key, genre.id);
      }
      for (const [sortOrder, source] of ordered.entries()) {
        await tx.collectionBook.upsert({
          where: {
            collectionId_bookId: {
              collectionId: collection.id,
              bookId: source.bookId,
            },
          },
          create: {
            collectionId: collection.id,
            bookId: source.bookId,
            sortOrder,
          },
          update: { sortOrder },
        });
        const metadata = source.rawMetadata as Record<string, unknown> | null;
        const keys = new Set(["classics"]);
        const id = source.externalId;
        if (metadata?.workType === "poem" || /masa|oyan|batyr-bayan/.test(id))
          keys.add("poetry");
        if (/zhamal|qamar|aqbilek|abai-zholy|koshpendiler/.test(id))
          keys.add("novels");
        if (
          /zhusan/.test(id) ||
          metadata?.workType === "story" ||
          metadata?.workType === "short-story-collection"
        )
          keys.add("stories");
        if (/tar-zhol|koshpendiler|abai-zholy/.test(id)) keys.add("history");
        if (
          /altynsarin|qozha/.test(id) ||
          source.book.title.startsWith("Кел, балалар")
        )
          keys.add("children");
        if (
          /qara-sozder|ush-anyq/.test(id) ||
          source.book.title === "Қара сөздер"
        )
          keys.add("philosophy");
        await tx.bookGenre.createMany({
          data: [...keys].map((key) => ({
            bookId: source.bookId,
            genreId: genreIds.get(key)!,
          })),
          skipDuplicates: true,
        });
      }
    },
    { timeout: 30000 },
  );
  console.log(
    JSON.stringify({
      verifiedKazakhCollectionMembers: ordered.length,
      readableMembers: ordered.filter((source) =>
        verifiedIds.has(source.bookId),
      ).length,
      categories: Object.keys(labels).length,
    }),
  );
}
main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
