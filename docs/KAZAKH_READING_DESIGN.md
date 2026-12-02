# Kazakh reading: typography and presentation

Read-only implementation audit, 2026-11-15. This document specifies small changes within the existing dark library design. No backend, reader or catalog files were modified by the designer. Browser geometry and installed font coverage have not been verified by this audit.

## Reader typography

- Replace the current generic `serif` / `sans-serif` CSS value with explicit fallback stacks while retaining the saved preference enum. Serif: `"Noto Serif", Cambria, "Times New Roman", "DejaVu Serif", serif`. Sans: `"Noto Sans", "Segoe UI", Arial, sans-serif`. Only reference bundled/licensed font files if actually present; do not add an external font request or claim that every device has these fonts.
- Keep 18–20px default text, the existing adjustable size and line spacing, and a preferred desktop measure around 42–48rem. Mobile padding should be 16–20px. Do not impose fixed line heights in pixels, fixed text block heights or letter spacing on body text.
- Preserve the actual source distinctions. Imported prose can use `.prose p + p { text-indent: 1.4em }`, modest paragraph spacing and left alignment. Imported verse should use a specific `.poem` / `.stanza` class, `text-indent: 0`, and preserved line breaks. Never apply paragraph indent or `white-space: pre-wrap` globally to every EPUB. Preserve existing table, footnote, heading, blockquote and source typography where it conveys structure.
- Use heading line-height 1.25–1.35, balanced margins and `break-after: avoid`; do not rename genuine section headings or add invented numbered chapters. The title of an independent poem can be its single genuine TOC entry. A source/license section must be explicitly identified as editorial metadata rather than original verse.
- Retain the current CFI restoration/generation guard and ResizeObserver. Font, theme, width and TOC changes must continue restoring the same passage; no character-based or screen-count-based fake printed pages.

## Three themes and controls

Retain the existing light `#faf8f3`, beige `#efe4ce`, and dark `#121218` backgrounds and body colors. The current common link color `#8662ba` yields approximately 4.43:1 on light, 3.73:1 on beige and 3.97:1 on dark, below the usual 4.5:1 normal-text target. Use a darker accent such as `#684294` on light/beige, and a lighter accent such as `#c4a6ff` on dark, with an underline independent of color.

Keep 44px interactive targets and visible keyboard focus. Settings labels, saved/error feedback and bookmark actions should remain localized. On small phones verify that the inline `min-height:400px` viewport does not leave the navigation controls needlessly below the screen; prefer a responsive minimum of roughly 240–280px where the available height requires it. Preserve vertical page scrolling and deliberate horizontal gestures without swallowing link taps or text selection.

## Covers and honest catalog labels

The existing `BookCover` typographic fallback already provides author/title, a stable palette derived from the slug, a spine and an accessible label saying that this is a catalog cover. Keep this system; no random artwork or invented historical edition cover is needed. Allow long Kazakh titles to wrap and ensure the author remains legible on a 150–180px mobile cover. A small `Өлең`, `Әңгіме` or `Роман` label, backed by actual metadata, helps readers distinguish individual poems from full novels. Do not present thirty poems as thirty novels or as a collected volume that was not imported.

Populate `Қазақ әдебиеті` with a readable-first view and separate the genuine `Метадеректер ғана` state. Existing metadata-only novels should remain discoverable without an active Read action. Use the requested categories as actual genre filters; absence of verified works in a category should produce an honest empty state rather than dummy cards. Keep ratings absent unless real user reviews exist.

## Required browser evidence

1. Render `Ә Ғ Қ Ң Ө Ұ Ү Һ І` and lowercase variants using the actual selected reader font; check missing glyph boxes, clipping and mixed fallback baselines.
2. Open at least one complete poem and one longer multi-section source if legally available. Compare beginning, end, stanza boundaries and original headings against the pinned source revision.
3. Test desktop and 320–390px mobile widths in all three themes, increased font size and line spacing. Verify source verse is not indented as prose.
4. Add a bookmark, change typography/theme, turn a page, reload, and resume the same real passage in another authenticated context.
5. Confirm metadata-only books cannot be opened for reading; source attribution and the exact license must remain visible from the detail page and included with derived EPUB files.
