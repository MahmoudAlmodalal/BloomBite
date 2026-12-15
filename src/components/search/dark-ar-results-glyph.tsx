// Vectors and paints from Figma Arabic Dark Pizza results and Filter.
const glyphs = {
  // Figma 365:1119
  back: [22, 22, <>
    <path d="M17.41667 11 L4.58333 11 M11 17.41667 L4.58333 11 L11 4.58333" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1122
  heart: [22, 22, <>
    <path d="M17.41667 12.83333 C18.7825 11.495 20.16667 9.89083 20.16667 7.79167 C20.16667 6.45453 19.63549 5.17217 18.69 4.22667 C17.7445 3.28117 16.46213 2.75 15.125 2.75 C13.51167 2.75 12.375 3.20833 11 4.58333 C9.625 3.20833 8.48833 2.75 6.875 2.75 C5.53787 2.75 4.2555 3.28117 3.31 4.22667 C2.36451 5.17217 1.83333 6.45453 1.83333 7.79167 C1.83333 9.9 3.20833 11.50417 4.58333 12.83333 L11 19.25 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:2827
  filterBack: [22, 22, <>
    <path d="M17.41667 11 L4.58333 11 M11 17.41667 L4.58333 11 L11 4.58333" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:2830
  filterHeart: [22, 22, <>
    <path d="M17.41667 12.83333 C18.7825 11.495 20.16667 9.89083 20.16667 7.79167 C20.16667 6.45453 19.63549 5.17217 18.69 4.22667 C17.7445 3.28117 16.46213 2.75 15.125 2.75 C13.51167 2.75 12.375 3.20833 11 4.58333 C9.625 3.20833 8.48833 2.75 6.875 2.75 C5.53787 2.75 4.2555 3.28117 3.31 4.22667 C2.36451 5.17217 1.83333 6.45453 1.83333 7.79167 C1.83333 9.9 3.20833 11.50417 4.58333 12.83333 L11 19.25 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:2834
  filterPizza: [24, 24, <>
    <path d="M15 11 L15.01 11 M11 15 L11.01 15 M16 16 L16.01 16" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M2 16 L22 22 L16 2 C12.6521 2.91789 9.60076 4.69138 7.14607 7.14607 C4.69138 9.60076 2.91789 12.6521 2 16 Z" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M5.71 17.11 C6.52152 14.41644 7.98729 11.96569 9.97649 9.97649 C11.96569 7.98729 14.41644 6.52152 17.11 5.71" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type DarkArResultsGlyphName = keyof typeof glyphs;

export function DarkArResultsGlyph({ name }: { name: DarkArResultsGlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
