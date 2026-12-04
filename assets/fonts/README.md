# Print fonts

Used only when a built practice test or its key is printed (`assets/testgen.js`, `.pt-doc` styles in
`assets/style.css`), so the browser lays the test out with the same fonts as the practice-test PDF builder
(`claude/practice-test-tools/build.py`). Browsers download them only when printing starts.
Subset to Latin and renamed `lcprint-*` (Dec 4, 2026).

| Files | Font | License |
|---|---|---|
| `lcprint-serif-*` | Liberation Serif 2 (Times New Roman widths) | SIL Open Font License 1.1 |
| `lcprint-display-*` | TeX Gyre Pagella (in place of Calisto MT) | GUST Font License |
| `lcprint-cover-*` | Carlito (Calibri widths) | SIL Open Font License 1.1 |
| `lcprint-symbol` | DejaVu Sans, the ➔ glyph only | Bitstream Vera / DejaVu license (free) |
