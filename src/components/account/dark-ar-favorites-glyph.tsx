// Vectors and paints from Figma Arabic Dark Favorites.
const glyphs = {
  // Figma 365:2113
  chef: [18, 18, <>
    <path d="M12.75 15.75 C12.94891 15.75 13.13968 15.67098 13.28033 15.53033 C13.42098 15.38968 13.5 15.19891 13.5 15 L13.5 10.9875 C13.5 10.64475 13.737 10.3545 14.04525 10.20675 C14.68348 9.90229 15.19365 9.38216 15.48572 8.73817 C15.77779 8.09417 15.83299 7.3677 15.64157 6.68697 C15.45015 6.00624 15.02442 5.415 14.43951 5.01761 C13.85461 4.62021 13.14813 4.44221 12.44475 4.515 C12.15507 3.84166 11.6744 3.26797 11.06218 2.86488 C10.44995 2.46178 9.73301 2.24696 9 2.24696 C8.26699 2.24696 7.55005 2.46178 6.93782 2.86488 C6.32559 3.26797 5.84493 3.84166 5.55525 4.515 C4.85219 4.44272 4.14618 4.62098 3.5617 5.01835 C2.97722 5.41573 2.55181 6.0067 2.36046 6.68708 C2.16912 7.36745 2.22413 8.09354 2.5158 8.73731 C2.80747 9.38109 3.31707 9.90122 3.95475 10.206 C4.263 10.3545 4.5 10.64475 4.5 10.98675 L4.5 15 C4.5 15.19891 4.57902 15.38968 4.71967 15.53033 C4.86032 15.67098 5.05109 15.75 5.25 15.75 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M4.5 12.75 L13.5 12.75" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:2199
  burger: [18, 18, <>
    <path d="M3 7.5 C3 6.30653 3.63214 5.16193 4.75736 4.31802 C5.88258 3.47411 7.4087 3 9 3 C10.5913 3 12.11742 3.47411 13.24264 4.31802 C14.36786 5.16193 15 6.30653 15 7.5 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M2.25 10.5 L15.75 10.5 M3.75 13.5 L14.25 13.5 C14.64782 13.5 15.02936 13.34196 15.31066 13.06066 C15.59196 12.77936 15.75 12.39782 15.75 12 L2.25 12 C2.25 12.39782 2.40804 12.77936 2.68934 13.06066 C2.97064 13.34196 3.35218 13.5 3.75 13.5 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:2096
  verified: [11, 11, <>
    <path d="M9.16667 2.75 L4.125 7.79167 L1.83333 5.5" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:2109
  star: [14, 14, <>
    <path d="M7 1.16667 L8.80833 4.84167 L12.83333 5.425 L9.91667 8.28333 L10.61667 12.25 L7 10.38333 L3.38333 12.25 L4.08333 8.28333 L1.16667 5.425 L5.19167 4.84167 Z" fill="#f5c46b" />
  </>],
  // Figma 365:2103
  clock: [14, 14, <>
    <path d="M12.83333 7 C12.83333 10.22166 10.22166 12.83333 7 12.83333 C3.77834 12.83333 1.16667 10.22166 1.16667 7 C1.16667 3.77834 3.77834 1.16667 7 1.16667 C10.22166 1.16667 12.83333 3.77834 12.83333 7 Z" fill="none" stroke="#a6abb5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M7 3.5 L7 7 L9.33333 8.16667" fill="none" stroke="#a6abb5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:2091
  chevron: [18, 18, <>
    <path d="M6.75 13.5 L11.25 9 L6.75 4.5" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:2121
  heart: [16, 16, <>
    <path d="M12.66667 9.33333 C13.66 8.36 14.66667 7.19333 14.66667 5.66667 C14.66667 4.69421 14.28036 3.76158 13.59272 3.07394 C12.90509 2.38631 11.97246 2 11 2 C9.82667 2 9 2.33333 8 3.33333 C7 2.33333 6.17333 2 5 2 C4.02754 2 3.09491 2.38631 2.40728 3.07394 C1.71964 3.76158 1.33333 4.69421 1.33333 5.66667 C1.33333 7.2 2.33333 8.36667 3.33333 9.33333 L8 14 Z" fill="#e5342a" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:2126
  dishStar: [12, 12, <>
    <path d="M6 1 L7.55 4.15 L11 4.65 L8.5 7.1 L9.1 10.5 L6 8.9 L2.9 10.5 L3.5 7.1 L1 4.65 L4.45 4.15 Z" fill="#f59e0b" />
  </>],
  // Figma 365:2212
  burgerDishStar: [12, 12, <>
    <path d="M6 1 L7.55 4.15 L11 4.65 L8.5 7.1 L9.1 10.5 L6 8.9 L2.9 10.5 L3.5 7.1 L1 4.65 L4.45 4.15 Z" fill="#f5c46b" />
  </>],
  // Figma 365:2130
  cart: [16, 16, <>
    <path d="M6 14 C6 14.36819 5.70152 14.66667 5.33333 14.66667 C4.96514 14.66667 4.66667 14.36819 4.66667 14 C4.66667 13.63181 4.96514 13.33333 5.33333 13.33333 C5.70152 13.33333 6 13.63181 6 14 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M13.33333 14 C13.33333 14.36819 13.03486 14.66667 12.66667 14.66667 C12.29848 14.66667 12 14.36819 12 14 C12 13.63181 12.29848 13.33333 12.66667 13.33333 C13.03486 13.33333 13.33333 13.63181 13.33333 14 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M1.36667 1.36667 L2.7 1.36667 L4.47333 9.64667 C4.53839 9.94991 4.70711 10.22098 4.95047 10.41324 C5.19384 10.60549 5.4966 10.7069 5.80667 10.7 L12.32667 10.7 C12.63012 10.69951 12.92432 10.59553 13.16068 10.40522 C13.39705 10.21492 13.56143 9.94969 13.62667 9.65333 L14.72667 4.7 L3.41333 4.7" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:2280
  mic: [20, 20, <>
    <path d="M10 1.66667 C11.38071 1.66667 12.5 2.78595 12.5 4.16667 L12.5 9.16667 C12.5 10.54738 11.38071 11.66667 10 11.66667 C8.61929 11.66667 7.5 10.54738 7.5 9.16667 L7.5 4.16667 C7.5 2.78595 8.61929 1.66667 10 1.66667 Z" fill="none" stroke="#7d838e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M15.83333 8.33333 L15.83333 10 C15.83333 11.5471 15.21875 13.03083 14.12479 14.12479 C13.03083 15.21875 11.5471 15.83333 10 15.83333 C8.4529 15.83333 6.96917 15.21875 5.87521 14.12479 C4.78125 13.03083 4.16667 11.5471 4.16667 10 L4.16667 8.33333 M10 15.83333 L10 18.33333" fill="none" stroke="#7d838e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:2285
  search: [20, 20, <>
    <path d="M15.83333 9.16667 C15.83333 12.84856 12.84856 15.83333 9.16667 15.83333 C5.48477 15.83333 2.5 12.84856 2.5 9.16667 C2.5 5.48477 5.48477 2.5 9.16667 2.5 C12.84856 2.5 15.83333 5.48477 15.83333 9.16667 Z" fill="none" stroke="#ff6b61" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M17.5 17.5 L13.91667 13.91667" fill="none" stroke="#ff6b61" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:5205
  emptyHeart: [42, 42, <>
    <path d="M33.25 24.5 C35.875 21.875 38.5 18.9 38.5 14.875 C38.5 12.32229 37.48594 9.87413 35.6809 8.0691 C33.87587 6.26406 31.42771 5.25 28.875 5.25 C25.725 5.25 23.625 6.125 21 8.75 C18.375 6.125 16.275 5.25 13.125 5.25 C10.57229 5.25 8.12413 6.26406 6.3191 8.0691 C4.51406 9.87413 3.5 12.32229 3.5 14.875 C3.5 18.9 6.125 21.875 8.75 24.5 L21 36.75 Z" fill="none" stroke="#e5342a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 365:2275
  back: [20, 20, <>
    <path d="M15.83333 10 L4.16667 10 M10 15.83333 L4.16667 10 L10 4.16667" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:5230
  emptyBack: [20, 20, <>
    <path d="M15.83333 10 L4.16667 10 M10 15.83333 L4.16667 10 L10 4.16667" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type DarkArFavoritesGlyphName = keyof typeof glyphs;

export function DarkArFavoritesGlyph({ name }: { name: DarkArFavoritesGlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
