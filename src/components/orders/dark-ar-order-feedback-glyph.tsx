// Vectors and paints from Figma Arabic Dark Rate order and Cancelled.
const glyphs = {
  // Figma 338:4727
  rated: [26, 26, <>
    <path d="M21.66667 6.5 L9.75 18.41667 L4.33333 13" fill="none" stroke="#0e1014" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4733
  star: [38, 38, <>
    <path d="M19 3.16667 L23.75 13.45833 L34.83333 14.725 L26.6 22.325 L28.81667 33.40833 L19 27.86667 L9.18333 33.40833 L11.4 22.325 L3.16667 14.725 L14.25 13.45833 Z" fill="#f59e0b" />
  </>],
  // Figma 338:4731
  emptyStar: [38, 38, <>
    <path d="M19 3.16667 L23.75 13.45833 L34.83333 14.725 L26.6 22.325 L28.81667 33.40833 L19 27.86667 L9.18333 33.40833 L11.4 22.325 L3.16667 14.725 L14.25 13.45833 Z" fill="#2a2e37" />
  </>],
  // Figma 338:4769
  bike: [20, 20, <>
    <path d="M7.5 14.16667 C7.5 15.54738 6.38071 16.66667 5 16.66667 C3.61929 16.66667 2.5 15.54738 2.5 14.16667 C2.5 12.78596 3.61929 11.66667 5 11.66667 C6.38071 11.66667 7.5 12.78596 7.5 14.16667 Z" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M17.5 14.16667 C17.5 15.54738 16.38071 16.66667 15 16.66667 C13.61929 16.66667 12.5 15.54738 12.5 14.16667 C12.5 12.78596 13.61929 11.66667 15 11.66667 C16.38071 11.66667 17.5 12.78596 17.5 14.16667 Z" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M5 14.16667 L8.33333 7.5 L12.5 7.5 L15 14.16667 M8.33333 7.5 L6.66667 5 L5 5" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4754
  smallStar: [20, 20, <>
    <path d="M10 1.66667 L12.5 7.08333 L18.33333 7.75 L14 11.75 L15.16667 17.58333 L10 14.66667 L4.83333 17.58333 L6 11.75 L1.66667 7.75 L7.5 7.08333 Z" fill="#f59e0b" />
  </>],
  // Figma 338:4802
  cancelled: [42, 42, <>
    <path d="M36.75 21 C36.75 29.69849 29.69849 36.75 21 36.75 C12.30151 36.75 5.25 29.69849 5.25 21 C5.25 12.30151 12.30151 5.25 21 5.25 C29.69849 5.25 36.75 12.30151 36.75 21 Z" fill="none" stroke="#ff8a80" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M26.25 15.75 L15.75 26.25 M15.75 15.75 L26.25 26.25" fill="none" stroke="#ff8a80" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4787
  rateBack: [20, 20, <>
    <path d="M15.83333 10 L4.16667 10 M10 15.83333 L4.16667 10 L10 4.16667" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4827
  cancelBack: [20, 20, <>
    <path d="M15.83333 10 L4.16667 10 M10 15.83333 L4.16667 10 L10 4.16667" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type DarkArOrderFeedbackGlyphName = keyof typeof glyphs;

export function DarkArOrderFeedbackGlyph({ name }: { name: DarkArOrderFeedbackGlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
