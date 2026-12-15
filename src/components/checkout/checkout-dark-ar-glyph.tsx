// Vectors and paints from Figma Arabic Dark Checkout.
const glyphs = {
  // Figma 365:1433
  pin: [20, 20, <>
    <path d="M16.66667 8.33333 C16.66667 12.49167 12.05 16.825 10.5 18.16667 C10.35575 18.27485 10.18031 18.33333 10 18.33333 C9.81969 18.33333 9.64425 18.27485 9.5 18.16667 C7.95 16.825 3.33333 12.49167 3.33333 8.33333 C3.33333 6.56522 4.03571 4.86953 5.28595 3.61929 C6.5362 2.36905 8.23189 1.66667 10 1.66667 C11.76811 1.66667 13.4638 2.36905 14.71405 3.61929 C15.96429 4.86953 16.66667 6.56522 16.66667 8.33333 Z" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M12.5 8.33333 C12.5 9.71405 11.38071 10.83333 10 10.83333 C8.61929 10.83333 7.5 9.71405 7.5 8.33333 C7.5 6.95262 8.61929 5.83333 10 5.83333 C11.38071 5.83333 12.5 6.95262 12.5 8.33333 Z" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1440
  address: [18, 18, <>
    <path d="M15 7.5 C15 11.2425 10.845 15.1425 9.45 16.35 C9.32018 16.44737 9.16228 16.5 9 16.5 C8.83772 16.5 8.67982 16.44737 8.55 16.35 C7.155 15.1425 3 11.2425 3 7.5 C3 5.9087 3.63214 4.38258 4.75736 3.25736 C5.88258 2.13214 7.4087 1.5 9 1.5 C10.5913 1.5 12.11742 2.13214 13.24264 3.25736 C14.36786 4.38258 15 5.9087 15 7.5 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M11.25 7.5 C11.25 8.74264 10.24264 9.75 9 9.75 C7.75736 9.75 6.75 8.74264 6.75 7.5 C6.75 6.25736 7.75736 5.25 9 5.25 C10.24264 5.25 11.25 6.25736 11.25 7.5 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1437
  addressChevron: [18, 18, <>
    <path d="M11.25 13.5 L6.75 9 L11.25 4.5" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1446
  clock: [20, 20, <>
    <path d="M18.33333 10 C18.33333 14.60237 14.60237 18.33333 10 18.33333 C5.39763 18.33333 1.66667 14.60237 1.66667 10 C1.66667 5.39763 5.39763 1.66667 10 1.66667 C14.60237 1.66667 18.33333 5.39763 18.33333 10 Z" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M10 5 L10 10 L13.33333 11.66667" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1454
  calendar: [22, 22, <>
    <path d="M4.58333 3.66667 L17.41667 3.66667 C18.42919 3.66667 19.25 4.48748 19.25 5.5 L19.25 18.33333 C19.25 19.34586 18.42919 20.16667 17.41667 20.16667 L4.58333 20.16667 C3.57081 20.16667 2.75 19.34586 2.75 18.33333 L2.75 5.5 C2.75 4.48748 3.57081 3.66667 4.58333 3.66667 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M14.66667 1.83333 L14.66667 5.5 M7.33333 1.83333 L7.33333 5.5 M2.75 9.16667 L19.25 9.16667 M7.33333 12.83333 L7.3425 12.83333 M11 12.83333 L11.00917 12.83333 M14.66667 12.83333 L14.67583 12.83333 M7.33333 16.5 L7.3425 16.5 M11 16.5 L11.00917 16.5" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1462
  check: [13, 13, <>
    <path d="M10.83333 3.25 L4.875 9.20833 L2.16667 6.5" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1530
  stepCheck: [16, 16, <>
    <path d="M13.33333 4 L6 11.33333 L2.66667 8" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1467
  card: [20, 20, <>
    <path d="M3.33333 4.16667 L16.66667 4.16667 C17.58714 4.16667 18.33333 4.91286 18.33333 5.83333 L18.33333 14.16667 C18.33333 15.08714 17.58714 15.83333 16.66667 15.83333 L3.33333 15.83333 C2.41286 15.83333 1.66667 15.08714 1.66667 14.16667 L1.66667 5.83333 C1.66667 4.91286 2.41286 4.16667 3.33333 4.16667 Z" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M1.66667 8.33333 L18.33333 8.33333 M5 12.5 L8.33333 12.5" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1485
  cash: [24, 24, <>
    <path d="M4 6 L20 6 C21.10457 6 22 6.89543 22 8 L22 16 C22 17.10457 21.10457 18 20 18 L4 18 C2.89543 18 2 17.10457 2 16 L2 8 C2 6.89543 2.89543 6 4 6 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M14 12 C14 13.10457 13.10457 14 12 14 C10.89543 14 10 13.10457 10 12 C10 10.89543 10.89543 10 12 10 C13.10457 10 14 10.89543 14 12 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6 12 L6.01 12 M18 12 L18.01 12" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1541
  shield: [20, 20, <>
    <path d="M16.66667 10.83333 C16.66667 15 13.75 17.08334 10.28333 18.29167 C10.1018 18.35318 9.90461 18.35024 9.725 18.28334 C6.25 17.08334 3.33333 15 3.33333 10.83333 L3.33333 5 C3.33333 4.77899 3.42113 4.56703 3.57741 4.41074 C3.73369 4.25446 3.94565 4.16667 4.16667 4.16667 C5.83333 4.16667 7.91667 3.16667 9.36667 1.9 C9.54321 1.74917 9.76779 1.66629 10 1.66629 C10.23221 1.66629 10.45679 1.74917 10.63333 1.9 C12.09167 3.175 14.16667 4.16667 15.83333 4.16667 C16.05435 4.16667 16.26631 4.25446 16.42259 4.41074 C16.57887 4.56703 16.66667 4.77899 16.66667 5 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M7.5 10 L9.16667 11.66667 L12.5 8.33333" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4051
  alert: [42, 42, <>
    <path d="M36.75 21 C36.75 29.69849 29.69849 36.75 21 36.75 C12.30151 36.75 5.25 29.69849 5.25 21 C5.25 12.30151 12.30151 5.25 21 5.25 C29.69849 5.25 36.75 12.30151 36.75 21 Z" fill="none" stroke="#ff8a80" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M21 12.25 L21 22.75 M21 28.875 L21.0175 28.875" fill="none" stroke="#ff8a80" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4076
  back: [20, 20, <>
    <path d="M15.83333 10 L4.16667 10 M10 15.83333 L4.16667 10 L10 4.16667" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type CheckoutDarkArGlyphName = keyof typeof glyphs;

export function CheckoutDarkArGlyph({ name }: { name: CheckoutDarkArGlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
