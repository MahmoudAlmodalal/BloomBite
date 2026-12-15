// Vectors and paints from the Figma Dark EN frames.
const glyphs = {
  // Figma 342:6444
  plus: [14, 14, <>
    <path d="M2.91667 7 L11.08333 7 M7 2.91667 L7 11.08333" fill="none" stroke="#ff6b61" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 342:6468
  add: [18, 18, <>
    <path d="M3.75 9 L14.25 9 M9 3.75 L9 14.25" fill="none" stroke="#ff6b61" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 342:6486
  cash: [20, 20, <>
    <path d="M3.33333 5 L16.66667 5 C17.58714 5 18.33333 5.74619 18.33333 6.66667 L18.33333 13.33333 C18.33333 14.25381 17.58714 15 16.66667 15 L3.33333 15 C2.41286 15 1.66667 14.25381 1.66667 13.33333 L1.66667 6.66667 C1.66667 5.74619 2.41286 5 3.33333 5 Z" fill="none" stroke="#6ee7a0" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M11.66667 10 C11.66667 10.92047 10.92047 11.66667 10 11.66667 C9.07953 11.66667 8.33333 10.92047 8.33333 10 C8.33333 9.07953 9.07953 8.33333 10 8.33333 C10.92047 8.33333 11.66667 9.07953 11.66667 10 Z" fill="none" stroke="#6ee7a0" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type DarkPaymentGlyphName = keyof typeof glyphs;

export function DarkPaymentGlyph({ name }: { name: DarkPaymentGlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
