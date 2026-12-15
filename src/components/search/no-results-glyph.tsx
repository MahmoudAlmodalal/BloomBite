// Vector paths and paints from Figma Arabic Search no results 336:711.
const glyphs = {
  // Figma 336:792
  empty: [42, 42, <>
    <path d="M31.5 19.25 C31.5 26.01549 26.01549 31.5 19.25 31.5 C12.48451 31.5 7 26.01549 7 19.25 C7 12.48451 12.48451 7 19.25 7 C26.01549 7 31.5 12.48451 31.5 19.25 Z" fill="none" stroke="#ec0800" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M35 35 L28.875 28.875 M14 19.25 L24.5 19.25" fill="none" stroke="#ec0800" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 336:779
  back: [20, 20, <>
    <path d="M15.83333 10 L4.16667 10 M10 15.83333 L4.16667 10 L10 4.16667" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type NoResultsGlyphName = keyof typeof glyphs;

export function NoResultsGlyph({ name }: { name: NoResultsGlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
