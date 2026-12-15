// Vector paths and paints from Figma Arabic Filters 338:485.
const glyphs = {
  // Figma 338:507
  pizza: [24, 24, <>
    <path d="M15 11 L15.01 11 M11 15 L11.01 15 M16 16 L16.01 16" fill="none" stroke="#ec0800" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M2 16 L22 22 L16 2 C12.6521 2.91789 9.60076 4.69138 7.14607 7.14607 C4.69138 9.60076 2.91789 12.6521 2 16 Z" fill="none" stroke="#ec0800" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M5.71 17.11 C6.52152 14.41644 7.98729 11.96569 9.97649 9.97649 C11.96569 7.98729 14.41644 6.52152 17.11 5.71" fill="none" stroke="#ec0800" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type FiltersGlyphName = keyof typeof glyphs;

export function FiltersGlyph({ name }: { name: FiltersGlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
