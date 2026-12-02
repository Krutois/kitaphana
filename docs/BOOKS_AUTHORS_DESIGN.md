# Books, authors and poetry — design audit

Reviewed 19 November 2026. Scope: current cover/portrait components, author detail, source-and-rights panel, poetry styling and the actual `.local/quality-390-reader.png` capture. No application code or database records were changed by the designer. The capture predates the new grouped poetry edition; it is evidence for existing typography, not a claim that the new collection has been tested.

## Required bounded changes

1. **Cover identity.** Keep the established Premium Dark palette and 2:3 outer cover area. Display a verified exact-edition cover completely, with `object-fit: contain`, so titles/author names are not cropped; use a quiet matching or neutral background for letterboxing. Do not stretch images. For Standard Ebooks, match the cover embedded in the actually imported edition, and retain original/derived file SHA, cover SHA, image source, artist and rights evidence. Do not use a same-title cover from another edition merely because the work matches.
2. **Explicit fallback.** The existing typographic palette, title, author and ornament can remain. Add a compact visible label: `Типографикалық мұқаба` / `Типографическая обложка` / `Typographic cover`. This distinguishes KITAPHANA artwork from an official edition cover. Use the same wording in its accessible description; after an image error the fallback must retain title/author and cover dimensions. A provenance status should be available on book detail, without crowding every card with technical metadata.
3. **Author truthfulness.** An approved portrait should be cropped with `object-fit: cover` inside its existing round frame. Without approved portrait rights, show the existing initial and give it an accessible description meaning “author initial,” rather than describing it as a photograph. Display a verified name and actual work count. Omit an unavailable biography; do not fill the gap with invented prose. Translator/editor/publisher contributions should have separate labels and should not silently become book authors.
4. **One poetry card per defined collection.** Present the Abai selection as one card, titled `Өлеңдер жинағы`, with author `Абай Құнанбайұлы` and the verified poem count. A subtitle such as “23 verified poems from pinned Wikisource revisions” is an editorial description of this selection, not a claim of a historical print edition or of “all poems.” Keep other authors and other source editions separate. Do not re-label a single Altynsarin poem as a known published collection; identify a curated selection honestly if a singleton collection is necessary.

## Poetry reading specification

Use one literary XHTML section per poem and a TOC containing its unmodified original title. Preserve exact line breaks, punctuation, spelling and stanza separation. The existing `.poem` styles already remove paragraph indentation and use start alignment, with comfortable stanza gaps; retain them. Do not justify verse or merge its lines into prose. The inspected 390px capture shows readable Kazakh letters and clear separation between two stanzas. The existing font-size, line-height, width and four themes remain independent of the global site theme.

For the 23-poem Abai selection, use the verified editorial order recorded by the importer, with a visible collection title/author and a source notice that states its actual scope. Each TOC item opens the corresponding poem. Previous/next chapter becomes previous/next poem naturally through the existing chapter controls. Keep 44px touch controls, explicit tools disclosure and keyboard focus. Do not add decorative transitions during reading.

Search results for `Қыс`, `Күз` or other included titles should name the matching poem and link to the collection’s real section. Old public book links may redirect to the collection, but retained personal reading links must still restore existing file/CFI locations when an exact migration is unavailable. Do not imply that an old position has been migrated when it has only been retained on the legacy reader.

## Final visual acceptance

- Actual verified SE image is correct for the title/author/edition, legible and uncropped at 320, 390 and 1440px.
- Intentionally failed image loads produce the labelled typographic cover with no broken icon or layout shift.
- Author monogram is distinguished from a photograph; a source-backed portrait has an accessible name.
- The poetry catalog has one visible card for the defined Abai collection, rather than 23 poem cards.
- The new collection opens on mobile, preserves all original stanzas and provides TOC, next/previous poem, settings, bookmarks and resume.
- New screenshots and runtime results must be recorded by QA; this read-only design audit does not claim those checks passed.

## Final review checkpoint — 21 November 2026

Source inspection confirms that the bounded cover/portrait recommendations above are implemented: the outer book frame remains 2:3, actual images use `object-fit: contain`, failed image URLs switch to a visibly labelled localized typographic cover, and author initials have a localized accessible description distinct from a portrait. No application code, database, server, build or browser was changed or started by this designer.

Fresh `.local/books-authors-*` captures are still pending at this checkpoint. The existing 17 November images predate grouped-poetry integration and are not treated as evidence for the current collection, cover imports or author presentation. QA has been asked for ready-state 320/390/1440px home/catalog, collection, cover, author and reader captures. A final pixel review will be recorded here only after those actual files have been inspected.

## Final visual inspection — 25 November 2026

Team Lead inspected the actual final-production captures `books-authors-390-cover.png`, `books-authors-320-catalog.png`, `books-authors-1440-home.png`, `books-authors-390-author.png`, `books-authors-390-poetry.png`, plus the PDF ending canvas. Exact-edition covers and related-book images now load; the catalog shows 58 logical readable books and one Abai collection rather than individual poem cards. Rights notes are collapsed, duplicate rights presentations removed, and mobile controls fit the viewport. The poetry title, Kazakh letters and serif typography are visible. Full original stanza fidelity, navigation and saved CFI are covered by separate functional tests, not inferred from a title-page screenshot.

QA's final matrix passed 18 ready-state route visits at 320/390/1440px, checking image loading, optimized image HTTP responses and horizontal overflow. This is Chromium mobile emulation, not a physical iPhone/Safari check. Remaining editorial polish includes duplicate localized genre labels and untranslated source-provided rights wording; neither is claimed fixed. The previous pending checkpoint remains as history.
