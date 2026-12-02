import "dotenv/config";
import JSZip from "jszip";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { createHash } from "node:crypto";
import { db } from "../src/lib/db";
import { storeFile } from "../src/lib/storage";

const originalText =
  "Reading is a conversation across time. A library gives every reader a quiet place to ask new questions. Read a page slowly, write down one idea, and return tomorrow. This original educational sample was created for KITAPHANA. It is released under CC0 1.0 Universal. No copyrighted book text is included.";
async function samples() {
  const zip = new JSZip();
  zip.file("mimetype", "application/epub+zip", { compression: "STORE" });
  zip.file(
    "META-INF/container.xml",
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  );
  zip.file(
    "OEBPS/content.opf",
    '<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book-id">urn:kitaphana:reading-sample</dc:identifier><dc:title>Reading as a Practice — CC0 sample</dc:title><dc:language>en</dc:language><dc:creator>KITAPHANA</dc:creator><dc:rights>CC0 1.0 Universal</dc:rights><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="chapter"/></spine></package>',
  );
  zip.file(
    "OEBPS/nav.xhtml",
    '<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol><li><a href="chapter.xhtml">A quiet beginning</a></li></ol></nav></body></html>',
  );
  zip.file(
    "OEBPS/chapter.xhtml",
    `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>A quiet beginning</title></head><body><h1>A quiet beginning</h1>${Array.from({ length: 8 }, (_, i) => `<h2>Reflection ${i + 1}</h2><p>${originalText}</p>`).join("")}</body></html>`,
  );
  const epub = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
  });
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  for (let i = 0; i < 3; i++) {
    const page = pdf.addPage([595, 842]);
    page.drawText("Reading as a Practice", { x: 55, y: 770, font, size: 24 });
    page.drawText("Original KITAPHANA educational sample - CC0 1.0", {
      x: 55,
      y: 735,
      font,
      size: 11,
    });
    const lines = originalText.match(/.{1,78}(?:\s|$)/g) ?? [originalText];
    lines.forEach((line, n) =>
      page.drawText(line.trim(), { x: 55, y: 690 - n * 24, font, size: 13 }),
    );
    page.drawText(`Page ${i + 1}`, { x: 55, y: 60, font, size: 10 });
  }
  return [
    { format: "EPUB" as const, bytes: epub, mime: "application/epub+zip" },
    {
      format: "PDF" as const,
      bytes: Buffer.from(await pdf.save()),
      mime: "application/pdf",
    },
  ];
}
async function main() {
  const genres = [
    ["fiction", "Көркем әдебиет", "Художественная литература", "Fiction"],
    ["classics", "Классика", "Классика", "Classics"],
    ["science", "Ғылым", "Наука", "Science"],
    ["history", "Тарих", "История", "History"],
    ["philosophy", "Философия", "Философия", "Philosophy"],
    ["business", "Бизнес", "Бизнес", "Business"],
    ["technology", "Технология", "Технологии", "Technology"],
    [
      "children",
      "Балалар әдебиеті",
      "Детская литература",
      "Children's literature",
    ],
  ];
  for (const [slug, name, nameRu, nameEn] of genres)
    await db.genre.upsert({
      where: { slug },
      create: { slug, name, nameRu, nameEn },
      update: { name, nameRu, nameEn },
    });
  const authorData = [
    {
      slug: "abai-qunanbaiuly",
      name: "Абай Құнанбайұлы",
      biography:
        "Қазақ ақыны, ойшыл және ағартушы (1845–1904). Metadata: Encyclopaedia Britannica, Abay Qunanbayuli. Text rights are not asserted.",
    },
    {
      slug: "mukhtar-auezov",
      name: "Мұхтар Әуезов",
      biography:
        "Қазақ жазушысы және ғалым (1897–1961). «Абай жолы» роман-эпопеясының авторы. Metadata: Encyclopaedia Britannica, Mukhtar Auezov. Metadata only; no full text supplied.",
    },
    {
      slug: "leo-tolstoy",
      name: "Лев Толстой",
      biography:
        "Russian novelist (1828–1910), author of War and Peace and Anna Karenina. Metadata: Encyclopaedia Britannica. No full text supplied.",
    },
    {
      slug: "jane-austen",
      name: "Jane Austen",
      biography:
        "English novelist (1775–1817), author of Pride and Prejudice. Metadata: British Library / Encyclopaedia Britannica. No full text supplied.",
    },
    {
      slug: "kitaphana-editorial",
      name: "KITAPHANA Editorial",
      biography:
        "Original educational sample author for local development. All sample reading content is explicitly released under CC0 1.0 Universal.",
    },
  ];
  for (const a of authorData)
    await db.author.upsert({ where: { slug: a.slug }, create: a, update: a });
  const entries = [
    [
      "qara-sozder",
      "Қара сөздер",
      "abai-qunanbaiuly",
      "kk",
      null,
      "Абайдың адамгершілік, білім және қоғам туралы қара сөздері. Бұл жазбада тек библиографиялық мәліметтер бар.",
      "philosophy",
    ],
    [
      "abai-zholy",
      "Абай жолы",
      "mukhtar-auezov",
      "kk",
      null,
      "Мұхтар Әуезовтің Абай өміріне арналған роман-эпопеясы. Толық мәтінді тарату құқығы берілмеген.",
      "classics",
    ],
    [
      "war-and-peace",
      "War and Peace",
      "leo-tolstoy",
      "en",
      1869,
      "Leo Tolstoy’s novel about Russian society during the Napoleonic era. Metadata only; no licensed edition supplied.",
      "classics",
    ],
    [
      "pride-and-prejudice",
      "Pride and Prejudice",
      "jane-austen",
      "en",
      1813,
      "Jane Austen’s novel exploring family, social expectations and judgement. Metadata only.",
      "classics",
    ],
    [
      "anna-karenina",
      "Анна Каренина",
      "leo-tolstoy",
      "ru",
      1878,
      "Роман Льва Толстого о семье, обществе и личном выборе. Только библиографическая запись.",
      "fiction",
    ],
    [
      "reading-as-a-practice",
      "Reading as a Practice — CC0 sample",
      "kitaphana-editorial",
      "en",
      2026,
      "DEVELOPMENT SAMPLE: original educational text created for KITAPHANA, CC0 1.0 Universal. EPUB and PDF are available for testing the real reader.",
      "technology",
    ],
  ] as const;
  for (const [
    slug,
    title,
    authorSlug,
    languageCode,
    publicationYear,
    description,
    genreSlug,
  ] of entries) {
    const author = await db.author.findUniqueOrThrow({
      where: { slug: authorSlug },
    });
    const genre = await db.genre.findUniqueOrThrow({
      where: { slug: genreSlug },
    });
    const isSample = slug === "reading-as-a-practice";
    await db.book.upsert({
      where: { slug },
      create: {
        slug,
        title,
        description,
        languageCode,
        publicationYear,
        visibility: "PUBLISHED",
        sampleContent: isSample,
        readingAvailability: isSample ? "AVAILABLE" : "METADATA_ONLY",
        pageCount: isSample ? 3 : null,
        authors: { create: { authorId: author.id } },
        genres: { create: { genreId: genre.id } },
      },
      update: {},
    });
  }
  const sample = await db.book.findUniqueOrThrow({
    where: { slug: "reading-as-a-practice" },
  });
  for (const item of await samples()) {
    if (
      await db.bookFile.findFirst({
        where: { bookId: sample.id, format: item.format },
      })
    )
      continue;
    const key = `books/${sample.id}/original-cc0.${item.format.toLowerCase()}`;
    try {
      await storeFile(key, item.bytes, item.mime);
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !("code" in error) ||
        error.code !== "EEXIST"
      )
        throw error;
    }
    await db.bookFile.create({
      data: {
        bookId: sample.id,
        format: item.format,
        storageKey: key,
        originalFilename: `reading-as-a-practice.${item.format.toLowerCase()}`,
        mimeType: item.mime,
        fileSize: item.bytes.length,
        checksum: createHash("sha256").update(item.bytes).digest("hex"),
        rightsStatus: "AUTHORIZED",
        accessPolicy: "AUTHENTICATED",
        license:
          "Original educational content by KITAPHANA; CC0 1.0 Universal (https://creativecommons.org/publicdomain/zero/1.0/).",
      },
    });
  }
  const allBooks = await db.book.findMany({ select: { id: true, slug: true } });
  for (const c of [
    {
      slug: "kazakh-classics",
      title: "Қазақ классикасы",
      description:
        "Қазақ әдебиетінің негізгі шығармалары. Толық мәтінге құқық болмаған жағдайда тек кітап мәліметтері көрсетіледі.",
      slugs: ["qara-sozder", "abai-zholy"],
    },
    {
      slug: "world-literature",
      title: "Әлем әдебиеті",
      description:
        "Әлем әдебиетінің танымал туындылары туралы библиографиялық жинақ.",
      slugs: ["war-and-peace", "pride-and-prejudice", "anna-karenina"],
    },
    {
      slug: "first-steps",
      title: "Оқуды бастау",
      description:
        "DEVELOPMENT SAMPLE: a short, original CC0 educational text for trying the EPUB and PDF reader.",
      slugs: ["reading-as-a-practice"],
    },
  ])
    await db.collection.upsert({
      where: { slug: c.slug },
      create: {
        slug: c.slug,
        title: c.title,
        description: c.description,
        published: true,
        books: {
          create: c.slugs.map((slug, sortOrder) => ({
            bookId: allBooks.find((b) => b.slug === slug)!.id,
            sortOrder,
          })),
        },
      },
      update: {},
    });
  console.log(
    "Seeded bibliographic metadata, taxonomy, collections and original CC0 EPUB/PDF. No accounts, reviews, ratings or popularity events were fabricated.",
  );
}
main()
  .catch((error) => {
    console.error(
      "Seed failed:",
      error instanceof Error ? error.message : "unknown",
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
