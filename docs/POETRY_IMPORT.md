# Poetry collections — backend contract

Individual poems are sections, not independent public book cards. `upsertImportRecord` routes explicit `rawMetadata.workType=poem` or `recordLevel=poem` through `groupPoemImport`. Existing prose and already published poetry collections use the existing import path.

The collection reuses `Book`, `BookFile`, `BookSource` and `BookRights`; there is no database migration or duplicate book schema. Identity includes normalized verified author, language, source edition and license. Known revision-pinned original Kazakh Wikisource transcriptions have one source-selection identity per author. Other sources require an explicit reviewed `poetrySourceEdition={key,label,authorVerified:true}`; unreviewed translations and multiple authors fail closed. A source must include a complete pinned UTF-8 `sourceTextFile` and SHA-256. Unknown editions and metadata-only individual poems cannot silently create public cards.

`BookSource.rawMetadata` for a collection:

```text
workType: poetry_collection
poetryCollection:
  version: 1
  key, authorName, languageCode, sourceEdition
  selection: true
  completeAgainstEdition: false
  verifiedPoemCount
  readerValidationStatus: SOURCE_VERIFIED
  poems[]:
    provider, externalId, title, position, href, sourceUrl
    sourceRevisionId?, sourceTextSha256, originalText, original source record
    legacyBookId?, legacySlug?
    aliases[]? (duplicate text from another source ID; provenance retained)
```

Duplicate source IDs update their existing position; a second source ID with identical complete-text SHA becomes an alias rather than a second section. Every poem has a stable XHTML filename derived from its provider/source ID. All original lines, stanzas and punctuation are converted without literary changes. EPUB includes real poem titles, a complete TOC and per-poem source/right attribution. It explicitly describes a KITAPHANA selection, not a known print edition or all of the author's poetry.

Old standalone `BookSource.rawMetadata.poetryMembership` contains `collectionBookId`, `collectionSlug`, `sectionHref`, `position`, `sourceTextSha256`. Legacy Book/File IDs, favorites, shelves, bookmarks and reading progress are preserved. Existing CFIs remain valid in their original files; no numerical CFI migration is invented. The UI may redirect the old detail URL to the collection while retaining the original `/read/<legacyBookId>` reader and a link to the collection section. Search should include canonical titles and `poems[].aliases[].title` where present.

Collection updates preserve prior BookFile versions, so saved positions using an older file remain valid. Source attribution is atomically merged into legacy source JSON without replacing unrelated metadata. Concurrent group updates use an advisory lock per group, while the normal import keeps its existing job fence. A new group with one verified poem is staged DRAFT; the bootstrap intentionally leaves the existing single Altynsarin poem legacy-only instead of claiming a published collection.

Changed content is saved with fresh source metadata and `fullBookValidation.status=SOURCE_VERIFIED`, with no accepted file proofs. Previous `FULLY_READABLE` proofs are not carried to a changed EPUB; the normal source upsert replaces them. Unchanged reimports return early and preserve accepted proofs. New readers should select the newest file version, while a saved `progress.bookFileId` still takes priority so historical positions remain valid. `generatorVersion=2` includes explicit Wikisource contributor/history attribution per poem and on the license page.

Bootstrap preparation (no DB writes; immutable EPUB cache files are prepared):

```powershell
node --import tsx scripts/poetry-consolidate.ts
```

After a verified backup and explicit lead authorization:

```powershell
node --import tsx scripts/poetry-consolidate.ts --apply --backup .local/backups/<verified-snapshot>
```

The result is written to `.local/poetry-grouping-result.json`. The current source selection contains 23 Abai poems and one Altynsarin poem; only Abai has enough verified works to create the public selection. New source editions require independent rights/authorship review. SOURCE_VERIFIED is not an assertion of successful browser reading; the tester must verify the actual collection, TOC, stanza fidelity, bookmarks and progress.
