// Vectors and paints from the Figma Dark EN frames.
const glyphs = {
  // Figma 365:726
  back: [20, 20, <>
    <path d="M4.16667 10 L15.83333 10 M10 4.16667 L15.83333 10 L10 15.83333" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:811
  phone: [16, 16, <>
    <path d="M4.66667 1.33333 L11.33333 1.33333 C12.06971 1.33333 12.66667 1.93029 12.66667 2.66667 L12.66667 13.33333 C12.66667 14.06971 12.06971 14.66667 11.33333 14.66667 L4.66667 14.66667 C3.93029 14.66667 3.33333 14.06971 3.33333 13.33333 L3.33333 2.66667 C3.33333 1.93029 3.93029 1.33333 4.66667 1.33333 Z" fill="none" stroke="#7d838e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8 12 L8.00667 12" fill="none" stroke="#7d838e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:816
  methodMail: [16, 16, <>
    <path d="M2.66667 2.66667 L13.33333 2.66667 C14.06971 2.66667 14.66667 3.26362 14.66667 4 L14.66667 12 C14.66667 12.73638 14.06971 13.33333 13.33333 13.33333 L2.66667 13.33333 C1.93029 13.33333 1.33333 12.73638 1.33333 12 L1.33333 4 C1.33333 3.26362 1.93029 2.66667 2.66667 2.66667 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M14.66667 4.66667 L8 8 L1.33333 4.66667" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:822
  info: [18, 18, <>
    <path d="M16.5 9 C16.5 13.14214 13.14214 16.5 9 16.5 C4.85786 16.5 1.5 13.14214 1.5 9 C1.5 4.85786 4.85786 1.5 9 1.5 C13.14214 1.5 16.5 4.85786 16.5 9 Z" fill="none" stroke="#8ab4ff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M9 12 L9 9 M9 6 L9.0075 6" fill="none" stroke="#8ab4ff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:871
  timer: [16, 16, <>
    <path d="M14.66667 8 C14.66667 11.6819 11.6819 14.66667 8 14.66667 C4.3181 14.66667 1.33333 11.6819 1.33333 8 C1.33333 4.3181 4.3181 1.33333 8 1.33333 C11.6819 1.33333 14.66667 4.3181 14.66667 8 Z" fill="none" stroke="#7d838e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8 4 L8 8 L10.66667 9.33333" fill="none" stroke="#7d838e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type DarkArAuthGlyphName = keyof typeof glyphs;

export function DarkArAuthGlyph({ name }: { name: DarkArAuthGlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
