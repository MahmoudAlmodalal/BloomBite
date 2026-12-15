// Vector paths and paints from Figma Arabic Payment failed 336:899.
const glyphs = {
  // Figma 336:980
  alert: [42, 42, <>
    <path d="M36.75 21 C36.75 29.69849 29.69849 36.75 21 36.75 C12.30151 36.75 5.25 29.69849 5.25 21 C5.25 12.30151 12.30151 5.25 21 5.25 C29.69849 5.25 36.75 12.30151 36.75 21 Z" fill="none" stroke="#b91c1c" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M21 12.25 L21 22.75 M21 28.875 L21.0175 28.875" fill="none" stroke="#b91c1c" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 336:967
  back: [20, 20, <>
    <path d="M15.83333 10 L4.16667 10 M10 15.83333 L4.16667 10 L10 4.16667" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type PaymentFailedGlyphName = keyof typeof glyphs;

export function PaymentFailedGlyph({ name }: { name: PaymentFailedGlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
