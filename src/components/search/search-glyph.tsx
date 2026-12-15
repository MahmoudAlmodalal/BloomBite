// Vector paths and paints from the Figma Arabic Search 227:844.
const glyphs = {
  // Figma 284:1765
  back: [20, 20, <>
    <path d="M4.16667 10 L15.83333 10 M10 4.16667 L15.83333 10 L10 15.83333" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 227:860
  magnifier: [20, 20, <>
    <path d="M15.83333 9.16667 C15.83333 12.84856 12.84856 15.83333 9.16667 15.83333 C5.48477 15.83333 2.5 12.84856 2.5 9.16667 C2.5 5.48477 5.48477 2.5 9.16667 2.5 C12.84856 2.5 15.83333 5.48477 15.83333 9.16667 Z" fill="none" stroke="#ec0800" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M17.5 17.5 L13.91667 13.91667" fill="none" stroke="#ec0800" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 227:864
  mic: [20, 20, <>
    <path d="M10 1.66667 C11.38071 1.66667 12.5 2.78595 12.5 4.16667 L12.5 9.16667 C12.5 10.54738 11.38071 11.66667 10 11.66667 C8.61929 11.66667 7.5 10.54738 7.5 9.16667 L7.5 4.16667 C7.5 2.78595 8.61929 1.66667 10 1.66667 Z" fill="none" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M15.83333 8.33333 L15.83333 10 C15.83333 11.5471 15.21875 13.03083 14.12479 14.12479 C13.03083 15.21875 11.5471 15.83333 10 15.83333 C8.4529 15.83333 6.96917 15.21875 5.87521 14.12479 C4.78125 13.03083 4.16667 11.5471 4.16667 10 L4.16667 8.33333 M10 15.83333 L10 18.33333" fill="none" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 227:872
  recent: [14, 14, <>
    <path d="M12.83333 7 C12.83333 10.22166 10.22166 12.83333 7 12.83333 C3.77834 12.83333 1.16667 10.22166 1.16667 7 C1.16667 3.77834 3.77834 1.16667 7 1.16667 C10.22166 1.16667 12.83333 3.77834 12.83333 7 Z" fill="none" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M7 3.5 L7 7 L9.33333 8.16667" fill="none" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 227:876
  remove: [12, 12, <>
    <path d="M9 3 L3 9 M3 3 L9 9" fill="none" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 227:909
  trend: [18, 18, <>
    <path d="M16.5 5.25 L10.125 11.625 L6.375 7.875 L1.5 12.75" fill="none" stroke="#15803d" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M12 5.25 L16.5 5.25 L16.5 9.75" fill="none" stroke="#15803d" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 227:973
  rating: [11, 11, <>
    <path d="M5.5 0.91667 L6.92083 3.80417 L10.08333 4.2625 L7.79167 6.50833 L8.34167 9.625 L5.5 8.15833 L2.65833 9.625 L3.20833 6.50833 L0.91667 4.2625 L4.07917 3.80417 Z" fill="#f59e0b" />
  </>],
} as const;

export type SearchGlyphName = keyof typeof glyphs;

export function SearchGlyph({ name }: { name: SearchGlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
