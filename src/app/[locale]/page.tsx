import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import {
  getBooks,
  getFeaturedAuthors,
  getCollections,
  getGenres,
} from "@/lib/catalog";
import { dictionary, isLocale } from "@/i18n";
import { libraryMessages } from "@/i18n/real-library";
import { fullBookMessages } from "@/i18n/full-books";
import { modernLibraryMessages } from "@/i18n/modern-library";
import type { Book, Collection, Author, Genre } from "@/components/types";
import { BookCover } from "@/components/books/cover";
import { BookGrid } from "@/components/books/book-card";
import {
  BookSection,
  CollectionCards,
  AuthorCards,
  GenreChips,
} from "@/components/books/public-sections";
import { ContinueReading } from "@/components/books/continue-reading";
import { Reveal } from "@/components/layout/reveal";
export const dynamic = "force-dynamic";
export default async function Home({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const d = dictionary(locale);
  const m = libraryMessages(locale);
  const full = fullBookMessages(locale);
  const modern = modernLibraryMessages(locale);
  const proseText = {
    kk: {
      title: "Қазақ әдебиеті: толық мәтіндер",
      empty:
        "Түпнұсқа қазақша проза мен танымдық шығармалар. Толықтығы мен оқуға рұқсаты тексерілген.",
      fictionEmpty:
        "Қазақша романдар мен повестердің рұқсат етілген толық мәтіндері әзірге жоқ. Қолжетімді прозаны төменнен, ал өлеңдер жинақтарын жеке бөлімнен табасыз.",
      poetry: "Өлеңдер жинағы",
      poetryNote:
        "Жеке өлеңдер толық көлемді проза кітаптарының санына кірмейді.",
    },
    ru: {
      title: "Казахская литература: полные тексты",
      empty:
        "Оригинальная казахская проза и познавательные произведения с проверенными полнотой и правами на чтение.",
      fictionEmpty:
        "Разрешённых полных текстов казахских романов и повестей пока нет. Доступная проза показана ниже, сборники стихов — в отдельном разделе.",
      poetry: "Сборники казахской поэзии",
      poetryNote:
        "Отдельные стихотворения не входят в число полноразмерных прозаических книг.",
    },
    en: {
      title: "Kazakh literature: complete texts",
      empty:
        "Original Kazakh prose and nonfiction with verified completeness and reading permission.",
      fictionEmpty:
        "No licensed complete Kazakh novels or novellas are available yet. Available prose appears below; poetry collections have their own section.",
      poetry: "Kazakh poetry collections",
      poetryNote:
        "Individual poems are not counted as full-length prose books.",
    },
  }[locale];
  const [
    newest,
    readingSelection,
    authors,
    collections,
    genres,
    kazakhProse,
    poetry,
    kazakhFiction,
    contemporaryKazakh,
    kazakhNovels,
  ] = await Promise.all([
    getBooks({
      shelf: "reading",
      workType: "prose",
      sort: "newest",
      pageSize: 6,
    }),
    getBooks({
      shelf: "reading",
      workType: "prose",
      sort: "title",
      pageSize: 6,
    }),
    getFeaturedAuthors(),
    getCollections(),
    getGenres(),
    getBooks({
      shelf: "reading",
      workType: "prose",
      language: "kk",
      pageSize: 6,
    }),
    getBooks({
      shelf: "poetry",
      language: "kk",
      availability: "AVAILABLE",
      pageSize: 6,
    }),
    getBooks({
      shelf: "reading",
      workType: "fiction",
      language: "kk",
      pageSize: 6,
    }),
    getBooks({
      shelf: "reading",
      period: "contemporary",
      language: "kk",
      pageSize: 6,
    }),
    getBooks({
      shelf: "reading",
      workType: "novel",
      language: "kk",
      pageSize: 6,
    }),
  ]);
  const books = JSON.parse(JSON.stringify(newest.data)) as Book[];
  const readingBooks = JSON.parse(
    JSON.stringify(readingSelection.data),
  ) as Book[];
  const cs = JSON.parse(
    JSON.stringify(
      collections.filter((collection) => collection.bookCount > 0),
    ),
  ) as Collection[];
  const as = JSON.parse(JSON.stringify(authors)) as Author[];
  const gs = JSON.parse(JSON.stringify(genres)) as Genre[];
  const kazakhBooks = JSON.parse(
    JSON.stringify(
      [
        ...kazakhFiction.data,
        ...kazakhProse.data.filter(
          (book) =>
            !kazakhFiction.data.some((fiction) => fiction.id === book.id),
        ),
      ].slice(0, 6),
    ),
  ) as Book[];
  const poetryBooks = JSON.parse(JSON.stringify(poetry.data)) as Book[];
  const contemporaryBooks = JSON.parse(
    JSON.stringify(contemporaryKazakh.data),
  ) as Book[];
  const novelBooks = JSON.parse(JSON.stringify(kazakhNovels.data)) as Book[];
  const featured = [
    ...kazakhBooks,
    ...books.filter((book) => !kazakhBooks.some((item) => item.id === book.id)),
  ];
  return (
    <div className="container">
      <section className="hero">
        <Reveal className="hero-copy">
          <span className="eyebrow">{d.heroLabel}</span>
          <h1>{d.heroTitle}</h1>
          <p>{d.heroText}</p>
          <div className="hero-actions">
            <Link className="button button-primary" href={`/${locale}/catalog`}>
              {d.browse}
              <ArrowRight size={16} />
            </Link>
            <Link
              className="button button-secondary"
              href={`/${locale}/collections`}
            >
              {d.exploreCollections}
              <ArrowUpRight size={15} />
            </Link>
          </div>
        </Reveal>
        <Reveal className="hero-art">
          {featured.slice(0, 3).map((book) => (
            <Link
              className="hero-book"
              key={book.id}
              href={`/${locale}/books/${book.slug}`}
              aria-label={book.title}
            >
              <BookCover book={book} priority locale={locale} />
            </Link>
          ))}
          <span className="hero-caption">{d.footerLabel}</span>
        </Reveal>
      </section>
      <div className="hero-bottom">
        <span>{d.editorial}</span>
        <span>ҚАЗАҚША / РУССКИЙ / ENGLISH</span>
      </div>
      <ContinueReading locale={locale} />
      <nav
        className="category-list"
        aria-label={full.shelves}
        style={{ marginBlock: 24 }}
      >
        {[
          {
            label: modern.contemporaryKazakh,
            query: "shelf=reading&language=kk&period=contemporary",
          },
          {
            label: {
              kk: "Қазақ романдары",
              ru: "Казахские романы",
              en: "Kazakh novels",
            }[locale],
            query: "shelf=reading&language=kk&workType=novel",
          },
          {
            label: {
              kk: "Қазақ повестері",
              ru: "Казахские повести",
              en: "Kazakh novellas",
            }[locale],
            query: "shelf=reading&language=kk&workType=novella",
          },
          {
            label: {
              kk: "Қазақ әдебиеті",
              ru: "Казахская литература",
              en: "Kazakh literature",
            }[locale],
            query: "shelf=reading&language=kk",
          },
          {
            label: {
              kk: "Әлем әдебиеті",
              ru: "Мировая литература",
              en: "World literature",
            }[locale],
            query: "shelf=reading&language=en",
          },
          {
            label: {
              kk: "Өлеңдер жинағы",
              ru: "Сборники стихотворений",
              en: "Poetry collections",
            }[locale],
            query: "shelf=poetry",
          },
          { label: full.reading, query: "shelf=reading" },
          {
            label: modern.recommended,
            query: "shelf=reading&language=kk&workType=prose",
          },
          { label: modern.newBooks, query: "shelf=reading&sort=newest" },
        ].map((item) => (
          <Link
            key={item.query}
            className="category-chip"
            href={`/${locale}/catalog?${item.query}`}
          >
            {item.label}
          </Link>
        ))}
      </nav>
      <section className="section contemporary-kazakh-section">
        <div className="section-heading">
          <div>
            <h2>{modern.contemporaryKazakh}</h2>
            <p>{modern.contemporaryDescription}</p>
          </div>
          <Link
            href={`/${locale}/catalog?shelf=reading&language=kk&period=contemporary`}
          >
            {d.viewAll}
            <ArrowRight size={15} />
          </Link>
        </div>
        {contemporaryBooks.length ? (
          <BookGrid books={contemporaryBooks} locale={locale} />
        ) : (
          <div className="availability-note">
            <p>{modern.contemporaryEmpty}</p>
            <Link
              className="text-link"
              href={`/${locale}/catalog?shelf=bibliography&genre=contemporary-literature&language=kk`}
            >
              {modern.officialCatalog}
            </Link>
          </div>
        )}
      </section>
      <BookSection
        title={modern.kazakhNovels}
        books={novelBooks}
        locale={locale}
        href={`/${locale}/catalog?shelf=reading&language=kk&workType=novel`}
      />
      <section className="section kazakh-literature-section">
        <div className="section-heading">
          <div>
            <span className="eyebrow">KITAPHANA / ҚАЗАҚ ӘДЕБИЕТІ</span>
            <h2>{proseText.title}</h2>
            <p>{proseText.empty}</p>
          </div>
          <Link
            href={`/${locale}/catalog?shelf=reading&language=kk&workType=prose`}
          >
            {d.viewAll}
            <ArrowRight size={15} />
          </Link>
        </div>
        {kazakhFiction.pagination.total === 0 && (
          <p className="section-description">{proseText.fictionEmpty}</p>
        )}
        {kazakhBooks.length ? (
          <BookGrid books={kazakhBooks} locale={locale} />
        ) : (
          <Link
            className="button button-secondary"
            href={`/${locale}/catalog?shelf=bibliography&language=kk`}
          >
            {full.bibliography}
          </Link>
        )}
      </section>
      {poetryBooks.length > 0 && (
        <section className="section kazakh-poetry-section">
          <div className="section-heading">
            <div>
              <span className="eyebrow">KITAPHANA / ҚАЗАҚ ӘДЕБИЕТІ</span>
              <h2>{proseText.poetry}</h2>
              <p>{proseText.poetryNote}</p>
            </div>
            <Link href={`/${locale}/catalog?shelf=poetry&language=kk`}>
              {m.kazakhExplore}
              <ArrowRight size={15} />
            </Link>
          </div>
          <BookGrid books={poetryBooks} locale={locale} />
        </section>
      )}
      <BookSection
        title={full.reading}
        description={full.readingDescription}
        books={readingBooks}
        locale={locale}
        href={`/${locale}/catalog?shelf=reading&workType=prose`}
      />
      <BookSection
        title={modern.recommended}
        description={modern.recommendedDescription}
        books={featured.slice(0, 6)}
        locale={locale}
        href={`/${locale}/catalog?shelf=reading&language=kk&workType=prose`}
      />
      <section className="section">
        <div className="section-heading">
          <h2>{d.categories}</h2>
        </div>
        <GenreChips genres={gs} locale={locale} />
      </section>
      {cs.length > 0 && (
        <section className="section">
          <div className="section-heading">
            <div>
              <span className="eyebrow">KITAPHANA / EDITORIAL</span>
              <h2 style={{ marginTop: 10 }}>{d.exploreCollections}</h2>
            </div>
            <Link href={`/${locale}/collections`}>
              {d.viewAll}
              <ArrowRight size={15} />
            </Link>
          </div>
          <CollectionCards collections={cs.slice(0, 3)} locale={locale} />
        </section>
      )}
      <BookSection
        title={modern.newBooks}
        description={modern.newDescription}
        books={books}
        locale={locale}
        href={`/${locale}/catalog?shelf=reading&workType=prose&sort=newest`}
      />
      {as.length > 0 && (
        <section className="section">
          <div className="section-heading">
            <h2>{d.authors}</h2>
            <Link href={`/${locale}/authors`}>
              {d.viewAll}
              <ArrowRight size={15} />
            </Link>
          </div>
          <AuthorCards authors={as.slice(0, 4)} locale={locale} />
        </section>
      )}
    </div>
  );
}
