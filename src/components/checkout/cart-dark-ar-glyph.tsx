// Vectors and paints from Figma Arabic Dark Cart and Empty Cart.
const glyphs = {
  // Figma 365:1419
  back: [20, 20, <>
    <path d="M15.83333 10 L4.16667 10 M10 15.83333 L4.16667 10 L10 4.16667" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1423
  next: [20, 20, <>
    <path d="M15.83333 10 L4.16667 10 M10 15.83333 L4.16667 10 L10 4.16667" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1298
  verified: [11, 11, <>
    <path d="M9.16667 2.75 L4.125 7.79167 L1.83333 5.5" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1303
  chef: [16, 16, <>
    <path d="M11.33333 14 C11.51014 14 11.67971 13.92976 11.80474 13.80474 C11.92976 13.67971 12 13.51014 12 13.33333 L12 9.76667 C12 9.462 12.21067 9.204 12.48467 9.07267 C13.05198 8.80203 13.50547 8.3397 13.76508 7.76726 C14.0247 7.19482 14.07377 6.54907 13.90362 5.94397 C13.73347 5.33888 13.35504 4.81334 12.83512 4.4601 C12.31521 4.10686 11.68722 3.94863 11.062 4.01333 C10.80451 3.4148 10.37725 2.90486 9.83305 2.54656 C9.28885 2.18825 8.65157 1.9973 8 1.9973 C7.34843 1.9973 6.71115 2.18825 6.16695 2.54656 C5.62275 2.90486 5.19549 3.4148 4.938 4.01333 C4.31306 3.94908 3.68549 4.10754 3.16596 4.46076 C2.64642 4.81398 2.26827 5.33929 2.09819 5.94407 C1.92811 6.54884 1.97701 7.19425 2.23627 7.7665 C2.49553 8.33875 2.94851 8.80109 3.51533 9.072 C3.78933 9.204 4 9.462 4 9.766 L4 13.33333 C4 13.51014 4.07024 13.67971 4.19526 13.80474 C4.32029 13.92976 4.48986 14 4.66667 14 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M4 11.33333 L12 11.33333" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1330
  burger: [16, 16, <>
    <path d="M2.66667 6.66667 C2.66667 5.6058 3.22857 4.58839 4.22876 3.83824 C5.22896 3.08809 6.58551 2.66667 8 2.66667 C9.41449 2.66667 10.77104 3.08809 11.77124 3.83824 C12.77143 4.58839 13.33333 5.6058 13.33333 6.66667 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M2 9.33333 L14 9.33333 M3.33333 12 L12.66667 12 C13.02029 12 13.35943 11.85952 13.60948 11.60948 C13.85952 11.35943 14 11.02029 14 10.66667 L2 10.66667 C2 11.02029 2.14048 11.35943 2.39052 11.60948 C2.64057 11.85952 2.97971 12 3.33333 12 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1310
  minus: [16, 16, <>
    <path d="M3.33333 8 L12.66667 8" fill="none" stroke="#ff6b61" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1313
  plus: [16, 16, <>
    <path d="M3.33333 8 L12.66667 8 M8 3.33333 L8 12.66667" fill="none" stroke="#ff6b61" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1354
  coupon: [16, 16, <>
    <path d="M12.66667 3.33333 L3.33333 12.66667" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6 4.33333 C6 5.25381 5.25381 6 4.33333 6 C3.41286 6 2.66667 5.25381 2.66667 4.33333 C2.66667 3.41286 3.41286 2.66667 4.33333 2.66667 C5.25381 2.66667 6 3.41286 6 4.33333 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M13.33333 11.66667 C13.33333 12.58714 12.58714 13.33333 11.66667 13.33333 C10.74619 13.33333 10 12.58714 10 11.66667 C10 10.74619 10.74619 10 11.66667 10 C12.58714 10 13.33333 10.74619 13.33333 11.66667 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1350
  chevron: [18, 18, <>
    <path d="M11.25 13.5 L6.75 9 L11.25 4.5" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1361
  summary: [20, 20, <>
    <path d="M12.5 1.66667 L5 1.66667 C4.55797 1.66667 4.13405 1.84226 3.82149 2.15482 C3.50893 2.46738 3.33333 2.89131 3.33333 3.33333 L3.33333 16.66667 C3.33333 17.10869 3.50893 17.53262 3.82149 17.84518 C4.13405 18.15774 4.55797 18.33333 5 18.33333 L15 18.33333 C15.44203 18.33333 15.86595 18.15774 16.17851 17.84518 C16.49107 17.53262 16.66667 17.10869 16.66667 16.66667 L16.66667 5.83333 Z" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M11.66667 1.66667 L11.66667 5 C11.66667 5.44203 11.84226 5.86595 12.15482 6.17851 C12.46738 6.49107 12.89131 6.66667 13.33333 6.66667 L16.66667 6.66667 M8.33333 10.83333 L13.33333 10.83333 M8.33333 14.16667 L13.33333 14.16667 M6.66667 10.83333 L6.675 10.83333 M6.66667 14.16667 L6.675 14.16667" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:1375
  info: [16, 16, <>
    <path d="M14.66667 8 C14.66667 11.6819 11.6819 14.66667 8 14.66667 C4.3181 14.66667 1.33333 11.6819 1.33333 8 C1.33333 4.3181 4.3181 1.33333 8 1.33333 C11.6819 1.33333 14.66667 4.3181 14.66667 8 Z" fill="none" stroke="#7d838e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8 10.66667 L8 8 M8 5.33333 L8.00667 5.33333" fill="none" stroke="#7d838e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:3880
  bag: [42, 42, <>
    <path d="M10.5 12.25 L31.5 12.25 L33.25 36.75 L8.75 36.75 Z" fill="none" stroke="#e5342a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M15.75 12.25 C15.75 10.85761 16.30312 9.52226 17.28769 8.53769 C18.27225 7.55312 19.60761 7 21 7 C22.39239 7 23.72775 7.55312 24.71231 8.53769 C25.69688 9.52226 26.25 10.85761 26.25 12.25" fill="none" stroke="#e5342a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:3906
  emptyBack: [20, 20, <>
    <path d="M15.83333 10 L4.16667 10 M10 15.83333 L4.16667 10 L10 4.16667" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type CartDarkArGlyphName = keyof typeof glyphs;

export function CartDarkArGlyph({ name }: { name: CartDarkArGlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
