// Vector paths and paints from Figma Arabic Coupons 279:495.
const glyphs = {
  // Figma 279:514
  ticket: [20, 20, <>
    <path d="M1.66667 7.5 C2.32971 7.5 2.96559 7.76339 3.43443 8.23223 C3.90327 8.70107 4.16667 9.33696 4.16667 10 C4.16667 10.66304 3.90327 11.29893 3.43443 11.76777 C2.96559 12.23661 2.32971 12.5 1.66667 12.5 L1.66667 14.16667 C1.66667 14.60869 1.84226 15.03262 2.15482 15.34518 C2.46738 15.65774 2.89131 15.83333 3.33333 15.83333 L16.66667 15.83333 C17.10869 15.83333 17.53262 15.65774 17.84518 15.34518 C18.15774 15.03262 18.33333 14.60869 18.33333 14.16667 L18.33333 12.5 C17.67029 12.5 17.03441 12.23661 16.56557 11.76777 C16.09672 11.29893 15.83333 10.66304 15.83333 10 C15.83333 9.33696 16.09672 8.70107 16.56557 8.23223 C17.03441 7.76339 17.67029 7.5 18.33333 7.5 L18.33333 5.83333 C18.33333 5.39131 18.15774 4.96738 17.84518 4.65482 C17.53262 4.34226 17.10869 4.16667 16.66667 4.16667 L3.33333 4.16667 C2.89131 4.16667 2.46738 4.34226 2.15482 4.65482 C1.84226 4.96738 1.66667 5.39131 1.66667 5.83333 Z" fill="none" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M7.5 12.5 L12.5 7.5" fill="none" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 279:524
  copy: [12, 12, <>
    <path d="M5 4 L10 4 C10.55228 4 11 4.44772 11 5 L11 10 C11 10.55228 10.55228 11 10 11 L5 11 C4.44772 11 4 10.55228 4 10 L4 5 C4 4.44772 4.44772 4 5 4 Z" fill="none" stroke="#ec0800" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M2 8 C1.45 8 1 7.55 1 7 L1 2 C1 1.45 1.45 1 2 1 L7 1 C7.55 1 8 1.45 8 2" fill="none" stroke="#ec0800" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 279:536
  offer: [18, 18, <>
    <path d="M1.5 6.75 C2.09674 6.75 2.66903 6.98705 3.09099 7.40901 C3.51295 7.83097 3.75 8.40326 3.75 9 C3.75 9.59674 3.51295 10.16903 3.09099 10.59099 C2.66903 11.01295 2.09674 11.25 1.5 11.25 L1.5 12.75 C1.5 13.14782 1.65804 13.52936 1.93934 13.81066 C2.22064 14.09196 2.60218 14.25 3 14.25 L15 14.25 C15.39782 14.25 15.77936 14.09196 16.06066 13.81066 C16.34196 13.52936 16.5 13.14782 16.5 12.75 L16.5 11.25 C15.90326 11.25 15.33097 11.01295 14.90901 10.59099 C14.48705 10.16903 14.25 9.59674 14.25 9 C14.25 8.40326 14.48705 7.83097 14.90901 7.40901 C15.33097 6.98705 15.90326 6.75 16.5 6.75 L16.5 5.25 C16.5 4.85218 16.34196 4.47064 16.06066 4.18934 C15.77936 3.90804 15.39782 3.75 15 3.75 L3 3.75 C2.60218 3.75 2.22064 3.90804 1.93934 4.18934 C1.65804 4.47064 1.5 4.85218 1.5 5.25 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6.75 11.25 L11.25 6.75" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 281:1734
  back: [20, 20, <>
    <path d="M15.83333 10 L4.16667 10 M10 15.83333 L4.16667 10 L10 4.16667" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type CouponsGlyphName = keyof typeof glyphs;

export function CouponsGlyph({ name }: { name: CouponsGlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
