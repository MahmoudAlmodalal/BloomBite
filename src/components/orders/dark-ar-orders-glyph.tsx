// Vectors and paints from Figma Arabic Dark Orders.
const glyphs = {
  // Figma 338:4413
  all: [18, 18, <>
    <path d="M9 1.5 L16.5 5.25 L9 9 L1.5 5.25 Z" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M1.5 12.75 L9 16.5 L16.5 12.75 M1.5 9 L9 12.75 L16.5 9" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4408
  filterChef: [18, 18, <>
    <path d="M12.75 15.75 C12.94891 15.75 13.13968 15.67098 13.28033 15.53033 C13.42098 15.38968 13.5 15.19891 13.5 15 L13.5 10.9875 C13.5 10.64475 13.737 10.3545 14.04525 10.20675 C14.68348 9.90229 15.19365 9.38216 15.48572 8.73817 C15.77779 8.09417 15.83299 7.3677 15.64157 6.68697 C15.45015 6.00624 15.02442 5.415 14.43951 5.01761 C13.85461 4.62021 13.14813 4.44221 12.44475 4.515 C12.15507 3.84166 11.6744 3.26797 11.06218 2.86488 C10.44995 2.46178 9.73301 2.24696 9 2.24696 C8.26699 2.24696 7.55005 2.46178 6.93782 2.86488 C6.32559 3.26797 5.84493 3.84166 5.55525 4.515 C4.85219 4.44272 4.14618 4.62098 3.5617 5.01835 C2.97722 5.41573 2.55181 6.0067 2.36046 6.68708 C2.16912 7.36745 2.22413 8.09354 2.5158 8.73731 C2.80747 9.38109 3.31707 9.90122 3.95475 10.206 C4.263 10.3545 4.5 10.64475 4.5 10.98675 L4.5 15 C4.5 15.19891 4.57902 15.38968 4.71967 15.53033 C4.86032 15.67098 5.05109 15.75 5.25 15.75 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M4.5 12.75 L13.5 12.75" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4401
  filterBike: [18, 18, <>
    <path d="M16.5 13.125 C16.5 14.57475 15.32475 15.75 13.875 15.75 C12.42525 15.75 11.25 14.57475 11.25 13.125 C11.25 11.67525 12.42525 10.5 13.875 10.5 C15.32475 10.5 16.5 11.67525 16.5 13.125 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6.75 13.125 C6.75 14.57475 5.57475 15.75 4.125 15.75 C2.67525 15.75 1.5 14.57475 1.5 13.125 C1.5 11.67525 2.67525 10.5 4.125 10.5 C5.57475 10.5 6.75 11.67525 6.75 13.125 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M12 3.75 C12 4.16421 11.66421 4.5 11.25 4.5 C10.83579 4.5 10.5 4.16421 10.5 3.75 C10.5 3.33579 10.83579 3 11.25 3 C11.66421 3 12 3.33579 12 3.75 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M9 13.125 L9 10.5 L6.75 8.25 L9.75 6 L11.25 8.25 L12.75 8.25" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4396
  filterComplete: [18, 18, <>
    <path d="M16.5 9 C16.5 13.14214 13.14214 16.5 9 16.5 C4.85786 16.5 1.5 13.14214 1.5 9 C1.5 4.85786 4.85786 1.5 9 1.5 C13.14214 1.5 16.5 4.85786 16.5 9 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6.75 9 L8.25 10.5 L11.25 7.5" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4234
  italiano: [18, 18, <>
    <path d="M12.75 15.75 C12.94891 15.75 13.13968 15.67098 13.28033 15.53033 C13.42098 15.38968 13.5 15.19891 13.5 15 L13.5 10.9875 C13.5 10.64475 13.737 10.3545 14.04525 10.20675 C14.68348 9.90229 15.19365 9.38216 15.48572 8.73817 C15.77779 8.09417 15.83299 7.3677 15.64157 6.68697 C15.45015 6.00624 15.02442 5.415 14.43951 5.01761 C13.85461 4.62021 13.14813 4.44221 12.44475 4.515 C12.15507 3.84166 11.6744 3.26797 11.06218 2.86488 C10.44995 2.46178 9.73301 2.24696 9 2.24696 C8.26699 2.24696 7.55005 2.46178 6.93782 2.86488 C6.32559 3.26797 5.84493 3.84166 5.55525 4.515 C4.85219 4.44272 4.14618 4.62098 3.5617 5.01835 C2.97722 5.41573 2.55181 6.0067 2.36046 6.68708 C2.16912 7.36745 2.22413 8.09354 2.5158 8.73731 C2.80747 9.38109 3.31707 9.90122 3.95475 10.206 C4.263 10.3545 4.5 10.64475 4.5 10.98675 L4.5 15 C4.5 15.19891 4.57902 15.38968 4.71967 15.53033 C4.86032 15.67098 5.05109 15.75 5.25 15.75 Z" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M4.5 12.75 L13.5 12.75" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4281
  burger: [18, 18, <>
    <path d="M3 7.5 C3 6.30653 3.63214 5.16193 4.75736 4.31802 C5.88258 3.47411 7.4087 3 9 3 C10.5913 3 12.11742 3.47411 13.24264 4.31802 C14.36786 5.16193 15 6.30653 15 7.5 Z" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M2.25 10.5 L15.75 10.5 M3.75 13.5 L14.25 13.5 C14.64782 13.5 15.02936 13.34196 15.31066 13.06066 C15.59196 12.77936 15.75 12.39782 15.75 12 L2.25 12 C2.25 12.39782 2.40804 12.77936 2.68934 13.06066 C2.97064 13.34196 3.35218 13.5 3.75 13.5 Z" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4322
  pizza: [18, 18, <>
    <path d="M11.25 8.25 L11.2575 8.25 M8.25 11.25 L8.2575 11.25 M12 12 L12.0075 12" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M1.5 12 L16.5 16.5 L12 1.5 C9.48907 2.18842 7.20057 3.51854 5.35955 5.35955 C3.51854 7.20057 2.18842 9.48907 1.5 12 Z" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M4.2825 12.8325 C4.89114 10.81233 5.99047 8.97427 7.48237 7.48237 C8.97427 5.99047 10.81233 4.89114 12.8325 4.2825" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4368
  home: [18, 18, <>
    <path d="M2.25 7.125 L9 2.25 L15.75 7.125 L15.75 15 C15.75 15.19891 15.67098 15.38968 15.53033 15.53033 C15.38968 15.67098 15.19891 15.75 15 15.75 L11.25 15.75 L11.25 11.25 L6.75 11.25 L6.75 15.75 L3 15.75 C2.80109 15.75 2.61032 15.67098 2.46967 15.53033 C2.32902 15.38968 2.25 15.19891 2.25 15 Z" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4229
  calendar: [14, 14, <>
    <path d="M2.91667 2.33333 L11.08333 2.33333 C11.72767 2.33333 12.25 2.85567 12.25 3.5 L12.25 11.66667 C12.25 12.311 11.72767 12.83333 11.08333 12.83333 L2.91667 12.83333 C2.27233 12.83333 1.75 12.311 1.75 11.66667 L1.75 3.5 C1.75 2.85567 2.27233 2.33333 2.91667 2.33333 Z" fill="none" stroke="#7d838e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M9.33333 1.16667 L9.33333 3.5 M4.66667 1.16667 L4.66667 3.5 M1.75 5.83333 L12.25 5.83333" fill="none" stroke="#7d838e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4267
  chef: [16, 16, <>
    <path d="M11.33333 14 C11.51014 14 11.67971 13.92976 11.80474 13.80474 C11.92976 13.67971 12 13.51014 12 13.33333 L12 9.76667 C12 9.462 12.21067 9.204 12.48467 9.07267 C13.05198 8.80203 13.50547 8.3397 13.76508 7.76726 C14.0247 7.19482 14.07377 6.54907 13.90362 5.94397 C13.73347 5.33888 13.35504 4.81334 12.83512 4.4601 C12.31521 4.10686 11.68722 3.94863 11.062 4.01333 C10.80451 3.4148 10.37725 2.90486 9.83305 2.54656 C9.28885 2.18825 8.65157 1.9973 8 1.9973 C7.34843 1.9973 6.71115 2.18825 6.16695 2.54656 C5.62275 2.90486 5.19549 3.4148 4.938 4.01333 C4.31306 3.94908 3.68549 4.10754 3.16596 4.46076 C2.64642 4.81398 2.26827 5.33929 2.09819 5.94407 C1.92811 6.54884 1.97701 7.19425 2.23627 7.7665 C2.49553 8.33875 2.94851 8.80109 3.51533 9.072 C3.78933 9.204 4 9.462 4 9.766 L4 13.33333 C4 13.51014 4.07024 13.67971 4.19526 13.80474 C4.32029 13.92976 4.48986 14 4.66667 14 Z" fill="none" stroke="#f59933" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M4 11.33333 L12 11.33333" fill="none" stroke="#f59933" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4218
  bike: [16, 16, <>
    <path d="M14.66667 11.66667 C14.66667 12.95533 13.622 14 12.33333 14 C11.04467 14 10 12.95533 10 11.66667 C10 10.378 11.04467 9.33333 12.33333 9.33333 C13.622 9.33333 14.66667 10.378 14.66667 11.66667 Z" fill="none" stroke="#6ee7a0" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6 11.66667 C6 12.95533 4.95533 14 3.66667 14 C2.378 14 1.33333 12.95533 1.33333 11.66667 C1.33333 10.378 2.378 9.33333 3.66667 9.33333 C4.95533 9.33333 6 10.378 6 11.66667 Z" fill="none" stroke="#6ee7a0" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M10.66667 3.33333 C10.66667 3.70152 10.36819 4 10 4 C9.63181 4 9.33333 3.70152 9.33333 3.33333 C9.33333 2.96514 9.63181 2.66667 10 2.66667 C10.36819 2.66667 10.66667 2.96514 10.66667 3.33333 Z" fill="none" stroke="#6ee7a0" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8 11.66667 L8 9.33333 L6 7.33333 L8.66667 5.33333 L10 7.33333 L11.33333 7.33333" fill="none" stroke="#6ee7a0" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4309
  check: [16, 16, <>
    <path d="M14.66667 8 C14.66667 11.6819 11.6819 14.66667 8 14.66667 C4.3181 14.66667 1.33333 11.6819 1.33333 8 C1.33333 4.3181 4.3181 1.33333 8 1.33333 C11.6819 1.33333 14.66667 4.3181 14.66667 8 Z" fill="none" stroke="#6ee7a0" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6 8 L7.33333 9.33333 L10 6.66667" fill="none" stroke="#6ee7a0" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4258
  pin: [18, 18, <>
    <path d="M15 7.5 C15 11.2425 10.845 15.1425 9.45 16.35 C9.32018 16.44737 9.16228 16.5 9 16.5 C8.83772 16.5 8.67982 16.44737 8.55 16.35 C7.155 15.1425 3 11.2425 3 7.5 C3 5.9087 3.63214 4.38258 4.75736 3.25736 C5.88258 2.13214 7.4087 1.5 9 1.5 C10.5913 1.5 12.11742 2.13214 13.24264 3.25736 C14.36786 4.38258 15 5.9087 15 7.5 Z" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M11.25 7.5 C11.25 8.74264 10.24264 9.75 9 9.75 C7.75736 9.75 6.75 8.74264 6.75 7.5 C6.75 6.25736 7.75736 5.25 9 5.25 C10.24264 5.25 11.25 6.25736 11.25 7.5 Z" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4346
  undo: [18, 18, <>
    <path d="M2.25 5.25 L2.25 9.75 L6.75 9.75" fill="none" stroke="#ff6b61" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M15.75 12.75 C15.75 10.95979 15.03884 9.2429 13.77297 7.97703 C12.5071 6.71116 10.79021 6 9 6 C7.33884 6.00169 5.73664 6.61587 4.5 7.725 L2.25 9.75" fill="none" stroke="#ff6b61" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4254
  chevron: [16, 16, <>
    <path d="M10 12 L6 8 L10 4" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4441
  bell: [24, 24, <>
    <path d="M6 8 C6 6.4087 6.63214 4.88258 7.75736 3.75736 C8.88258 2.63214 10.4087 2 12 2 C13.5913 2 15.11742 2.63214 16.24264 3.75736 C17.36786 4.88258 18 6.4087 18 8 C18 15 21 17 21 17 L3 17 C3 17 6 15 6 8 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M10.3 21 C10.46738 21.30444 10.71345 21.55835 11.01249 21.73519 C11.31153 21.91204 11.65258 22.00533 12 22.00533 C12.34742 22.00533 12.68847 21.91204 12.98751 21.73519 C13.28655 21.55835 13.53262 21.30444 13.7 21" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4480
  back: [20, 20, <>
    <path d="M15.83333 10 L4.16667 10 M10 15.83333 L4.16667 10 L10 4.16667" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4454
  receipt: [42, 42, <>
    <path d="M10.5 5.25 L31.5 5.25 L31.5 36.75 L26.25 33.25 L21 36.75 L15.75 33.25 L10.5 36.75 Z" fill="none" stroke="#e5342a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M15.75 14 L26.25 14 M15.75 21 L26.25 21" fill="none" stroke="#e5342a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type DarkArOrdersGlyphName = keyof typeof glyphs;

export function DarkArOrdersGlyph({ name }: { name: DarkArOrdersGlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
