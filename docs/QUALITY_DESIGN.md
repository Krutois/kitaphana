# Quality design audit — initial 2026-11-15, visual review 2026-11-17

Scope: the existing KITAPHANA interface and reader. The initial audit was read-only and preceded application changes. The designer owns this document only; frontend/backend changes belong to their assigned implementers. Existing routes/components, README, previous design/test reports, reader code/CSS and the actual `.local/kazakh-reader-mobile.png` / `desktop.png` captures were inspected. The old mobile capture is a 390 CSS-pixel viewport at device scale 3; screenshot pixels must not be confused with CSS pixels.

## Initial reproducible findings

| ID  | Severity                          | Evidence and reproduction                                                                                                                                                                         | Bounded correction                                                                                                                                                                                       |
| --- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D01 | Medium                            | The actual 390px reader screenshot has a two-row toolbar, approximately 114 CSS px high. Back, title, fullscreen, TOC, bookmarks and settings compete for the narrow row.                         | Use one mobile primary row: Back, flexible title, tools toggle. Keep secondary actions in a clearly labelled, keyboard-accessible tools panel. Preserve 44px targets rather than shrinking icons to fit. |
| D02 | Medium                            | Reader preferences/theme options contain only dark/light/sepia.                                                                                                                                   | Add an independent OLED reader theme; do not change the website's Premium Dark identity or authentic book text.                                                                                          |
| D03 | Medium                            | Previous/next controls invoke page turns; chapter navigation is available only through TOC.                                                                                                       | Add separately labelled previous/next chapter controls using the real navigation hierarchy. Keep page and chapter actions semantically distinct.                                                         |
| D04 | Medium                            | PDF scaling is derived from the shared text width; no explicit zoom or fit-to-width action exists. Canvas is accompanied by a separate transcript rather than a positioned selectable text layer. | Use PDF-specific zoom and fit controls plus a real PDF.js text layer. Retain the transcript as an additional accessible representation. Do not pretend EPUB font controls alter a fixed-layout PDF.      |
| D05 | Medium                            | Header/progress are always shown; there is no distraction-free reading action.                                                                                                                    | Provide explicit focus mode, an always-reachable Show controls action and Escape recovery. Page navigation must remain available. Do not unexpectedly hide focused controls on a timer.                  |
| D06 | Low                               | Inline settings/select styles use the dark palette even when the reader is light or sepia.                                                                                                        | Apply reader-theme-aware select/panel backgrounds, native color scheme and visible focus.                                                                                                                |
| D07 | Candidate pending geometry checks | Narrow-screen CSS sets some header icon widths to 35px and metadata/action text to 10px. The source rules alone do not prove overflow or inaccessible touch geometry.                             | Measure all eight requested widths; retain 44px touch areas and use readable mobile metadata/action typography. Root reports 44px targets and 12px mobile text adjustments implemented.                  |

The sparse remainder of a short poetry page is not itself evidence of missing source text: stanza boundaries and pagination must be verified against the actual work. Do not fill the space with generated prose, stretch text, or relabel reflowed screens as historical printed pages.

## Design contract

Retain the existing dark library palette, lavender accent, understated borders, honest typographic covers and real availability badges. Keep ratings absent when no genuine reviews exist. Existing Radix filter drawers, reduced-motion handling and actual genre/language filters are useful working features and should not be replaced by decorative controls.

Reader defaults are 18px, line height 1.65 and a 680px preferred reading measure, with user controls retained. Font stacks explicitly include Kazakh/Cyrillic-capable system fallbacks; merely naming a font does not establish that it is installed on every user's device. Preserve original prose/poetry distinctions and the existing CFI reflow guard.

| Theme | Background | Main text | Link      |
| ----- | ---------- | --------- | --------- |
| Light | `#faf8f3`  | `#28231e` | `#684294` |
| Sepia | `#efe4ce`  | `#403424` | `#684294` |
| Dark  | `#121218`  | `#e7e5eb` | `#c4a6ff` |
| OLED  | `#000000`  | `#d8d5df` | `#c4a6ff` |

Links remain underlined. Theme selection is independent of global website preferences. PDF pages retain their document colors; the surrounding reader chrome follows its selected theme.

Small control feedback should use approximately 160ms transitions; panels may use approximately 200ms. Existing 350ms page-reveal motion already respects reduced motion. Do not add scroll effects, layout shifts or decorative animation to every book card.

## Implementation inspection after baseline GO

Current source inspection confirms the following implementations are present: four theme options and theme-aware select styles; 18px/1.65/680 defaults; compact mobile tools; explicit focus mode with a Show controls button; Escape/focus restoration; distinct chapter buttons; PDF zoom/fit controls and positioned PDF text-layer CSS. Focus mode retains page controls. These are source-level confirmations, not a substitute for browser execution.

The visual review below was completed on 2026-11-17 using the tester's actual captures. No new server, browser instance or competing build was started by the designer.

## First updated-build visual matrix (before final fixes)

| CSS width | Required review                                                                                           | Current visual status                                                                            |
| --------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 320       | Header/language selector, catalog filters, two-column cards, reader tools/panels, admin table containment | Home and compact reader inspected; V01/V02; reader image captured during loading                 |
| 375       | Long Kazakh titles, reader primary row and touch controls                                                 | Home inspected; contained two-column grid; reader image captured during loading                  |
| 390       | Compare compact toolbar against the initial 114px two-row capture; verify genuine verse and focus mode    | Home and OLED focus inspected; approximately 60px compact header; general reader image premature |
| 430       | Mobile reader with settings, bookmarks and safe-area spacing                                              | Home inspected; buttons/grid contained; general reader image captured during loading             |
| 768       | Tablet navigation, catalog drawer transition, detail cover/text balance                                   | Home inspected; four-plus-two preview rows; reader image captured during loading                 |
| 1024      | Desktop TOC rail, article measure and full control row                                                    | Home and ready dark reader inspected; clear verse and navigation; five-plus-one preview rows     |
| 1440      | Hero/featured work, grid rhythm, detail hierarchy and reader measure                                      | Home and ready dark reader inspected; cohesive six-card row and contained reading measure        |
| 1920      | Maximum content width, excessive empty areas and line length                                              | Home inspected; stable centered content width; reader image captured during loading              |

Additional acceptance: keyboard-visible focus, no hover-only essential action, no clipping at large font sizes, readable light/sepia controls, nonintrusive saved/error/conflict feedback and real EPUB/PDF content. Actual test commands/results belong to `FINAL_QUALITY_REPORT.md`; this document must not label an unexecuted review as passed.

## Actual visual review — 2026-11-17

Viewed via the image tool: `.local/quality-{320,375,390,430,768,1024,1440,1920}-kk-home.png`, the matching eight `reader.png` files, `quality-desktop-oled-focus.png`, `quality-mobile-oled-focus.png`, and `quality-mobile-pdf-zoom.png`. Full-page mobile home images were scaled by the image viewer; judgments about exact target dimensions rely on source/QA geometry rather than counting pixels in a resized preview.

The updated interface retains its Premium Dark identity and gives actual Kazakh works a prominent first book section. The hero is composed from genuine catalog covers; readable EPUB and metadata-only states remain visible. Mobile reader chrome is materially smaller than the initial two-row toolbar. The ready desktop reader and separate OLED focus captures show authentic text, balanced margins, preserved stanza/paragraph distinctions and clear page/chapter navigation. The OLED background is near-black and the Show controls action remains visible. The PDF capture at 200% intentionally shows only part of the fixed-layout document inside its scrolling region; that is expected zoom behavior and is not classified as whole-page overflow.

### Findings from the actual new captures

| ID  | Severity     | Reproducible evidence                                                                                                                                                                                                                  | Disposition                                                                                                                                                          |
| --- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V01 | Medium       | The homepage editorial card `Оқуды бастау` shows zero books and the English text `DEVELOPMENT SAMPLE: a short, original CC0 educational text for trying the EPUB and PDF reader.` This is visible on all inspected Kazakh home widths. | Sent to root. Root plans to exclude empty collections from homepage curation while retaining database records. A new capture is required for visual closure.         |
| V02 | Low          | At 320px, the typographic cover for `Dell'Emancipazione civile degl'Israeliti` clips the long Latin title horizontally. The ordinary card title beneath it remains wrapped/readable.                                                   | Sent to root. Root plans cover-specific word wrapping; metadata/text must remain unchanged. A new capture is required for visual closure.                            |
| V03 | Low          | Genre chips with identical Kazakh labels appear twice (`Балалар әдебиеті`, `Поэзия`, `Философия`) because distinct global and Kazakh-specific genre records share a label.                                                             | Documented for later label disambiguation. Do not destructively merge real genres solely for appearance.                                                             |
| V04 | Low          | The homepage author preview is alphabetic (`A-No. 1`, `A. L. O. E.`, `A.L.O.C.`, `Aaberg`) rather than a selected group of verified Kazakh authors.                                                                                    | A later editorial refinement can use existing author records such as Abai/Altynsarin. Do not fabricate popularity or rename real authors.                            |
| V05 | Evidence gap | Several general reader screenshots contain `Loading book...` plus an as-yet-white EPUB body and omit final controls. Other captures and the ready OLED/desktop screenshots show the theme applied correctly.                           | Request ready-state screenshots after the loading indicator disappears and controls are available. Do not classify premature captures as a persistent theme failure. |
| V06 | Low          | The mobile PDF settings panel separates the heading/close action and theme field into a loose two-column arrangement; the zoom field itself remains usable and labelled.                                                               | Minor future alignment refinement; no overlap or blocked action identified in the reviewed capture.                                                                  |

No critical or high-severity visual defect was identified in the reviewed captures. This conclusion is limited to the pixels inspected: automated viewport, focus, overflow and user-flow results remain the tester's evidence. V01/V02 have been handed to root for bounded fixes; this document does not edit application code or database content.

V07 — low, source/contrast calculation: the shared reader focus outline `#b89af7` has calculated contrast about 2.20:1 on light `#faf8f3` and 1.85:1 on sepia `#efe4ce`; the same color works well on dark/OLED. This is a computed color observation, not an executed keyboard screenshot failure. The existing darker link accent `#684294` is recommended for light/sepia focus indicators, retaining lavender for dark/OLED. Sent to root.

## Final post-fix visual confirmation — 2026-11-17

The tester reran the eight-width matrix and root reports **8/8 PASS**, with reader capture now waiting for actual `#work-source` Kazakh text and disappearance of the loading indicator. The designer independently reopened the overwritten `quality-{320,390,1440}-kk-home.png` and `quality-{320,390,1440}-reader.png` files. This post-fix confirmation supersedes the pending dispositions in the earlier historical matrix/finding table.

- **V01 closed:** the full-page 320px and 390px Kazakh homepage captures no longer show the zero-book English development collection. The editorial cards are populated `Қазақ әдебиеті`, `Әлем әдебиеті`, and `Қазақ классикасы`. Existing records were retained; the finding concerned public homepage selection.
- **V02 closed:** the long Italian cover title at 320px is wrapped within the typographic cover. The ordinary title and author beneath it remain legible. Extremely narrow covers can still break a long word across lines; this is a minor typographic compromise, not the earlier horizontal clipping.
- **V05 closed:** ready 320px, 390px and 1440px reader captures show actual `Күз` verses, Kazakh letters, applied dark theme, page/chapter buttons and progress. The loading indicator and premature white EPUB body are absent. The mobile header remains one row and the controls wrap without overlap.

The final 1440px homepage image is viewport-height rather than a full-page image; it supports the hero/initial Kazakh section review, while the full-page mobile captures provide the editorial-collection evidence. This distinction prevents attributing unseen page content to that desktop capture.

**Remaining low-priority observations:** V03 duplicated genre labels, V04 alphabetic author preview, V06 loose PDF settings alignment and V07 calculated light/sepia focus-ring contrast remain documented for later refinement. They are not described as corrected by this screenshot review. No application code was edited by the designer.

**QA artifact note:** the final 320px homepage capture contains a temporary `QA original PDF validation fixture` in New Arrivals and one hero cover; the 390px image does not. Root was notified to verify QA cleanup and, if needed, recapture the 320px page after test data is removed. This is evidence of overlapping test publication/capture and is not treated as a genuine imported Kazakh work or an intrinsic layout defect.
