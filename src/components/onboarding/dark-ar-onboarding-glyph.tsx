// Vectors and paints from the Figma Dark EN frames.
const glyphs = {
  // Figma 338:1240
  steam: [14, 34, <>
    <path d="M7 33 C1 28 13 24 7 18 C1 12 13 8 7 1" fill="none" stroke="#9ca3af" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="miter" />
  </>],
  // Figma 338:1310
  pin: [42, 42, <>
    <path d="M21 38.5 C21 38.5 33.25 27.65 33.25 17.5 C33.25 14.2511 31.95938 11.13526 29.66206 8.83794 C27.36474 6.54062 24.2489 5.25 21 5.25 C17.7511 5.25 14.63526 6.54062 12.33794 8.83794 C10.04062 11.13526 8.75 14.2511 8.75 17.5 C8.75 27.65 21 38.5 21 38.5 Z" fill="none" stroke="#e5342a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M25.375 17.5 C25.375 19.91625 23.41625 21.875 21 21.875 C18.58375 21.875 16.625 19.91625 16.625 17.5 C16.625 15.08375 18.58375 13.125 21 13.125 C23.41625 13.125 25.375 15.08375 25.375 17.5 Z" fill="none" stroke="#e5342a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:1350
  map: [42, 42, <>
    <path d="M15.75 7 L5.25 10.5 L5.25 35 L15.75 31.5 L26.25 35 L36.75 31.5 L36.75 7 L26.25 10.5 Z" fill="none" stroke="#e5342a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M15.75 7 L15.75 31.5 M26.25 10.5 L26.25 35" fill="none" stroke="#e5342a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:1339
  pinAction: [20, 20, <>
    <path d="M16.66667 8.33333 C16.66667 12.49167 12.05 16.825 10.5 18.16667 C10.35575 18.27485 10.18031 18.33333 10 18.33333 C9.81969 18.33333 9.64425 18.27485 9.5 18.16667 C7.95 16.825 3.33333 12.49167 3.33333 8.33333 C3.33333 6.56522 4.03571 4.86953 5.28595 3.61929 C6.5362 2.36905 8.23189 1.66667 10 1.66667 C11.76811 1.66667 13.4638 2.36905 14.71405 3.61929 C15.96429 4.86953 16.66667 6.56522 16.66667 8.33333 Z" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M12.5 8.33333 C12.5 9.71405 11.38071 10.83333 10 10.83333 C8.61929 10.83333 7.5 9.71405 7.5 8.33333 C7.5 6.95262 8.61929 5.83333 10 5.83333 C11.38071 5.83333 12.5 6.95262 12.5 8.33333 Z" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:1375
  back: [20, 20, <>
    <path d="M15.83333 10 L4.16667 10 M10 15.83333 L4.16667 10 L10 4.16667" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type DarkArOnboardingGlyphName = keyof typeof glyphs;

export function DarkArOnboardingGlyph({ name }: { name: DarkArOnboardingGlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
