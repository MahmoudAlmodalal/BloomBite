// Vector paths and paints from Figma Arabic Cart empty 336:339 and its tab bar.
const glyphs = {
  // Figma 336:446
  bag: [42, 42, <>
    <path d="M10.5 12.25 L31.5 12.25 L33.25 36.75 L8.75 36.75 Z" fill="none" stroke="#ec0800" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M15.75 12.25 C15.75 10.85761 16.30312 9.52226 17.28769 8.53769 C18.27225 7.55312 19.60761 7 21 7 C22.39239 7 23.72775 7.55312 24.71231 8.53769 C25.69688 9.52226 26.25 10.85761 26.25 12.25" fill="none" stroke="#ec0800" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 336:407
  back: [20, 20, <>
    <path d="M15.83333 10 L4.16667 10 M10 15.83333 L4.16667 10 L10 4.16667" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 277:253
  cartActive: [22, 22, <>
    <path d="M8.25 19.25 C8.25 19.75626 7.83959 20.16667 7.33333 20.16667 C6.82707 20.16667 6.41667 19.75626 6.41667 19.25 C6.41667 18.74374 6.82707 18.33333 7.33333 18.33333 C7.83959 18.33333 8.25 18.74374 8.25 19.25 Z" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M18.33333 19.25 C18.33333 19.75626 17.92293 20.16667 17.41667 20.16667 C16.91041 20.16667 16.5 19.75626 16.5 19.25 C16.5 18.74374 16.91041 18.33333 17.41667 18.33333 C17.92293 18.33333 18.33333 18.74374 18.33333 19.25 Z" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M1.87917 1.87917 L3.7125 1.87917 L6.15083 13.26417 C6.24028 13.68112 6.47228 14.05385 6.8069 14.3182 C7.14152 14.58255 7.55783 14.72199 7.98417 14.7125 L16.94917 14.7125 C17.36641 14.71183 17.77094 14.56885 18.09594 14.30718 C18.42094 14.04552 18.64696 13.68082 18.73667 13.27333 L20.24917 6.4625 L4.69333 6.4625" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 277:259
  homeInactive: [24, 24, <>
    <path d="M3 10.5 L12 3 L21 10.5 L21 20 C21 20.26522 20.89464 20.51957 20.70711 20.70711 C20.51957 20.89464 20.26522 21 20 21 L15 21 L15 14.5 L9 14.5 L9 21 L4 21 C3.73478 21 3.48043 20.89464 3.29289 20.70711 C3.10536 20.51957 3 20.26522 3 20 Z" fill="none" stroke="#6b7280" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type EmptyCartGlyphName = keyof typeof glyphs;

export function EmptyCartGlyph({ name }: { name: EmptyCartGlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
