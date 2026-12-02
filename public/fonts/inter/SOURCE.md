# Inter local font

- Official distributor: Google Fonts, `google/fonts` repository.
- Binary source: https://raw.githubusercontent.com/google/fonts/main/ofl/inter/Inter%5Bopsz%2Cwght%5D.ttf
- Original filename: `Inter[opsz,wght].ttf`; local filename: `Inter-Variable.ttf` (unmodified binary).
- License: SIL Open Font License 1.1; see adjacent `OFL.txt`.
- Size: 876576 bytes; one upright variable font, no redundant static weights or italic files.
- SHA-256: `29160a80ff49ddcab2c97711247e08b1fab27a484a329ce8b813d820dc559031`.
- Variable axes: `wght` 100–900; `opsz` 14–32.
- Validation: inspected TrueType header, cmap mappings to nonzero glyph IDs, and fvar. Explicit Unicode code points for Latin A–Z/a–z, Russian Cyrillic including Ё/ё, and Kazakh Әә Ғғ Ққ Ңң Өө Ұұ Үү Һһ Іі all map to glyphs.

Use this single family for headings and UI; system reader serif remains available. No runtime network request is required.

```css
@font-face {
  font-family: "Inter";
  src: url("/fonts/inter/Inter-Variable.ttf") format("truetype");
  font-style: normal;
  font-weight: 100 900;
  font-display: swap;
}
/* Frontend-owned root styles: */
/* font-family: "Inter", Arial, "Segoe UI", sans-serif; */
/* font-optical-sizing: auto; */
```

Optionally preload on the shared root layout with `as="font" type="font/ttf" crossorigin`, or use `next/font/local` with this file and `weight: "100 900"`, `style: "normal"`, `display: "swap"`. Do not declare an italic file that does not exist. This asset task does not modify application styles.

Manrope was evaluated and rejected: the official tested binary did not map several Kazakh-specific letters. It is not shipped as an application font.
