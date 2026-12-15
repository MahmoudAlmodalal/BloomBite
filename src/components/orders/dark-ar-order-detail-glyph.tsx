// Vectors and paints from Figma Arabic Dark Order details and tracking.
const glyphs = {
  // Figma 338:4507
  mapChef: [20, 20, <>
    <path d="M14.16667 17.5 C14.38768 17.5 14.59964 17.4122 14.75592 17.25592 C14.9122 17.09964 15 16.88768 15 16.66667 L15 12.20833 C15 11.8275 15.26333 11.505 15.60583 11.34083 C16.31498 11.00254 16.88183 10.42462 17.20636 9.70907 C17.53088 8.99352 17.59221 8.18633 17.37952 7.42997 C17.16683 6.6736 16.6938 6.01667 16.0439 5.57512 C15.39401 5.13357 14.60903 4.93579 13.8275 5.01667 C13.50564 4.26851 12.97156 3.63108 12.29131 3.1832 C11.61106 2.73532 10.81446 2.49662 10 2.49662 C9.18554 2.49662 8.38894 2.73532 7.70869 3.1832 C7.02844 3.63108 6.49436 4.26851 6.1725 5.01667 C5.39132 4.93635 4.60686 5.13442 3.95744 5.57595 C3.30802 6.01748 2.83534 6.67411 2.62274 7.43008 C2.41013 8.18606 2.47126 8.99282 2.79534 9.70813 C3.11942 10.42344 3.68564 11.00136 4.39417 11.34 C4.73667 11.505 5 11.8275 5 12.2075 L5 16.66667 C5 16.88768 5.0878 17.09964 5.24408 17.25592 C5.40036 17.4122 5.61232 17.5 5.83333 17.5 Z" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M5 14.16667 L15 14.16667" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4511
  mapHome: [20, 20, <>
    <path d="M2.5 7.91667 L10 2.5 L17.5 7.91667 L17.5 16.66667 C17.5 16.88768 17.4122 17.09964 17.25592 17.25592 C17.09964 17.4122 16.88768 17.5 16.66667 17.5 L12.5 17.5 L12.5 12.5 L7.5 12.5 L7.5 17.5 L3.33333 17.5 C3.11232 17.5 2.90036 17.4122 2.74408 17.25592 C2.5878 17.09964 2.5 16.88768 2.5 16.66667 Z" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4515
  rider: [24, 24, <>
    <path d="M22 17.5 C22 19.433 20.433 21 18.5 21 C16.567 21 15 19.433 15 17.5 C15 15.567 16.567 14 18.5 14 C20.433 14 22 15.567 22 17.5 Z" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M9 17.5 C9 19.433 7.433 21 5.5 21 C3.567 21 2 19.433 2 17.5 C2 15.567 3.567 14 5.5 14 C7.433 14 9 15.567 9 17.5 Z" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M16 5 C16 5.55228 15.55228 6 15 6 C14.44772 6 14 5.55228 14 5 C14 4.44772 14.44772 4 15 4 C15.55228 4 16 4.44772 16 5 Z" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M12 17.5 L12 14 L9 11 L13 8 L15 11 L17 11" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4535
  share: [20, 20, <>
    <path d="M17.5 4.16667 C17.5 5.54738 16.38071 6.66667 15 6.66667 C13.61929 6.66667 12.5 5.54738 12.5 4.16667 C12.5 2.78595 13.61929 1.66667 15 1.66667 C16.38071 1.66667 17.5 2.78595 17.5 4.16667 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M7.5 10 C7.5 11.38071 6.38071 12.5 5 12.5 C3.61929 12.5 2.5 11.38071 2.5 10 C2.5 8.61929 3.61929 7.5 5 7.5 C6.38071 7.5 7.5 8.61929 7.5 10 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M17.5 15.83333 C17.5 17.21404 16.38071 18.33333 15 18.33333 C13.61929 18.33333 12.5 17.21404 12.5 15.83333 C12.5 14.45262 13.61929 13.33333 15 13.33333 C16.38071 13.33333 17.5 14.45262 17.5 15.83333 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M7.15833 11.25833 L12.85 14.575 M12.84167 5.425 L7.15833 8.74167" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4544
  recenter: [20, 20, <>
    <path d="M18.33333 10 C18.33333 14.60237 14.60237 18.33333 10 18.33333 C5.39763 18.33333 1.66667 14.60237 1.66667 10 C1.66667 5.39763 5.39763 1.66667 10 1.66667 C14.60237 1.66667 18.33333 5.39763 18.33333 10 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M12.5 10 C12.5 11.38071 11.38071 12.5 10 12.5 C8.61929 12.5 7.5 11.38071 7.5 10 C7.5 8.61929 8.61929 7.5 10 7.5 C11.38071 7.5 12.5 8.61929 12.5 10 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4579
  done: [16, 16, <>
    <path d="M13.33333 4 L6 11.33333 L2.66667 8" fill="none" stroke="#2a2e37" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4566
  activeBike: [16, 16, <>
    <path d="M14.66667 11.66667 C14.66667 12.95533 13.622 14 12.33333 14 C11.04467 14 10 12.95533 10 11.66667 C10 10.378 11.04467 9.33333 12.33333 9.33333 C13.622 9.33333 14.66667 10.378 14.66667 11.66667 Z" fill="none" stroke="#e5342a" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6 11.66667 C6 12.95533 4.95533 14 3.66667 14 C2.378 14 1.33333 12.95533 1.33333 11.66667 C1.33333 10.378 2.378 9.33333 3.66667 9.33333 C4.95533 9.33333 6 10.378 6 11.66667 Z" fill="none" stroke="#e5342a" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M10.66667 3.33333 C10.66667 3.70152 10.36819 4 10 4 C9.63181 4 9.33333 3.70152 9.33333 3.33333 C9.33333 2.96514 9.63181 2.66667 10 2.66667 C10.36819 2.66667 10.66667 2.96514 10.66667 3.33333 Z" fill="none" stroke="#e5342a" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8 11.66667 L8 9.33333 L6 7.33333 L8.66667 5.33333 L10 7.33333 L11.33333 7.33333" fill="none" stroke="#e5342a" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4561
  stageHome: [16, 16, <>
    <path d="M2 6.33333 L8 2 L14 6.33333 L14 13.33333 C14 13.51014 13.92976 13.67971 13.80474 13.80474 C13.67971 13.92976 13.51014 14 13.33333 14 L10 14 L10 10 L6 10 L6 14 L2.66667 14 C2.48986 14 2.32029 13.92976 2.19526 13.80474 C2.07024 13.67971 2 13.51014 2 13.33333 Z" fill="none" stroke="#7d838e" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4595
  driverStar: [13, 13, <>
    <path d="M6.5 1.08333 L8.17917 4.49583 L11.91667 5.0375 L9.20833 7.69167 L9.85833 11.375 L6.5 9.64167 L3.14167 11.375 L3.79167 7.69167 L1.08333 5.0375 L4.82083 4.49583 Z" fill="none" stroke="#f5c46b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4588
  chat: [20, 20, <>
    <path d="M6.58333 16.66667 C8.17381 17.48255 10.0034 17.70354 11.74241 17.28981 C13.48141 16.87609 15.01546 15.85486 16.06813 14.41015 C17.12079 12.96544 17.62285 11.19226 17.48382 9.41013 C17.34479 7.62801 16.57382 5.95414 15.30984 4.69016 C14.04586 3.42618 12.37199 2.65521 10.58987 2.51618 C8.80774 2.37715 7.03456 2.87921 5.58985 3.93187 C4.14514 4.98454 3.12391 6.51859 2.71019 8.25759 C2.29646 9.9966 2.51745 11.82619 3.33333 13.41667 L1.66667 18.33333 Z" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4585
  phone: [20, 20, <>
    <path d="M18.33333 14.1 L18.33333 16.6 C18.33428 16.83208 18.28674 17.06181 18.19376 17.27446 C18.10078 17.4871 17.96442 17.67799 17.7934 17.83489 C17.62238 17.99179 17.42048 18.11124 17.20062 18.18559 C16.98077 18.25994 16.74781 18.28756 16.51667 18.26667 C13.95236 17.98803 11.48917 17.11179 9.325 15.70833 C7.31152 14.42889 5.60445 12.72181 4.325 10.70833 C2.91665 8.53434 2.0402 6.05916 1.76667 3.48333 C1.74584 3.25289 1.77323 3.02063 1.84708 2.80135 C1.92094 2.58207 2.03964 2.38057 2.19564 2.20968 C2.35163 2.03879 2.5415 1.90226 2.75316 1.80877 C2.96481 1.71528 3.19362 1.66688 3.425 1.66667 L5.925 1.66667 C6.32942 1.66269 6.72149 1.8059 7.02813 2.06961 C7.33478 2.33332 7.53506 2.69954 7.59167 3.1 C7.7 3.9 7.89167 4.68333 8.175 5.44167 C8.28712 5.73994 8.31139 6.0641 8.24492 6.37573 C8.17846 6.68737 8.02405 6.97343 7.8 7.2 L6.74167 8.25833 C7.92796 10.34462 9.65538 12.07204 11.74167 13.25833 L12.8 12.2 C13.02657 11.97595 13.31263 11.82154 13.62427 11.75508 C13.9359 11.68862 14.26006 11.71288 14.55833 11.825 C15.31667 12.10833 16.1 12.3 16.9 12.40833 C17.30481 12.46544 17.6745 12.66934 17.93878 12.98125 C18.20305 13.29315 18.34347 13.69131 18.33333 14.1 Z" fill="none" stroke="#ff6b61" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4605
  receipt: [20, 20, <>
    <path d="M3.33333 1.66667 L3.33333 18.33333 L5 17.5 L6.66667 18.33333 L8.33333 17.5 L10 18.33333 L11.66667 17.5 L13.33333 18.33333 L15 17.5 L16.66667 18.33333 L16.66667 1.66667 L15 2.5 L13.33333 1.66667 L11.66667 2.5 L10 1.66667 L8.33333 2.5 L6.66667 1.66667 L5 2.5 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6.66667 6.66667 L13.33333 6.66667 M6.66667 10 L13.33333 10 M6.66667 13.33333 L10.83333 13.33333" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4600
  chevron: [18, 18, <>
    <path d="M11.25 13.5 L6.75 9 L11.25 4.5" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4613
  pin: [14, 14, <>
    <path d="M11.66667 5.83333 C11.66667 8.74417 8.435 11.7775 7.35 12.71667 C7.24903 12.7924 7.12622 12.83333 7 12.83333 C6.87378 12.83333 6.75097 12.7924 6.65 12.71667 C5.565 11.7775 2.33333 8.74417 2.33333 5.83333 C2.33333 4.59566 2.825 3.40867 3.70017 2.5335 C4.57534 1.65833 5.76232 1.16667 7 1.16667 C8.23768 1.16667 9.42466 1.65833 10.29983 2.5335 C11.175 3.40867 11.66667 4.59566 11.66667 5.83333 Z" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8.75 5.83333 C8.75 6.79983 7.9665 7.58333 7 7.58333 C6.0335 7.58333 5.25 6.79983 5.25 5.83333 C5.25 4.86684 6.0335 4.08333 7 4.08333 C7.9665 4.08333 8.75 4.86684 8.75 5.83333 Z" fill="none" stroke="#2a2e37" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4667
  address: [18, 18, <>
    <path d="M15 7.5 C15 11.2425 10.845 15.1425 9.45 16.35 C9.32018 16.44737 9.16228 16.5 9 16.5 C8.83772 16.5 8.67982 16.44737 8.55 16.35 C7.155 15.1425 3 11.2425 3 7.5 C3 5.9087 3.63214 4.38258 4.75736 3.25736 C5.88258 2.13214 7.4087 1.5 9 1.5 C10.5913 1.5 12.11742 2.13214 13.24264 3.25736 C14.36786 4.38258 15 5.9087 15 7.5 Z" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M11.25 7.5 C11.25 8.74264 10.24264 9.75 9 9.75 C7.75736 9.75 6.75 8.74264 6.75 7.5 C6.75 6.25736 7.75736 5.25 9 5.25 C10.24264 5.25 11.25 6.25736 11.25 7.5 Z" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4675
  card: [18, 18, <>
    <path d="M3 3.75 L15 3.75 C15.82843 3.75 16.5 4.42157 16.5 5.25 L16.5 12.75 C16.5 13.57843 15.82843 14.25 15 14.25 L3 14.25 C2.17157 14.25 1.5 13.57843 1.5 12.75 L1.5 5.25 C1.5 4.42157 2.17157 3.75 3 3.75 Z" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M1.5 7.5 L16.5 7.5" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4683
  time: [18, 18, <>
    <path d="M3 1.5 L3 16.5 L4.5 15.75 L6 16.5 L7.5 15.75 L9 16.5 L10.5 15.75 L12 16.5 L13.5 15.75 L15 16.5 L15 1.5 L13.5 2.25 L12 1.5 L10.5 2.25 L9 1.5 L7.5 2.25 L6 1.5 L4.5 2.25 Z" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6 6 L12 6 M6 9 L12 9 M6 12 L9.75 12" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4701
  help: [20, 20, <>
    <path d="M18.33333 10 C18.33333 14.60237 14.60237 18.33333 10 18.33333 C5.39763 18.33333 1.66667 14.60237 1.66667 10 C1.66667 5.39763 5.39763 1.66667 10 1.66667 C14.60237 1.66667 18.33333 5.39763 18.33333 10 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M7.575 7.5 C7.77092 6.94306 8.15763 6.47342 8.66663 6.17428 C9.17563 5.87513 9.77408 5.76578 10.35598 5.86559 C10.93788 5.9654 11.46568 6.26794 11.8459 6.71961 C12.22612 7.17128 12.43421 7.74294 12.43333 8.33333 C12.43333 10 9.93333 10.83333 9.93333 10.83333 M10 14.16667 L10.00833 14.16667" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4714
  undo: [18, 18, <>
    <path d="M2.25 5.25 L2.25 9.75 L6.75 9.75" fill="none" stroke="#ff6b61" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M15.75 12.75 C15.75 10.95979 15.03884 9.2429 13.77297 7.97703 C12.5071 6.71116 10.79021 6 9 6 C7.33884 6.00169 5.73664 6.61587 4.5 7.725 L2.25 9.75" fill="none" stroke="#ff6b61" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4709
  helpSmall: [18, 18, <>
    <path d="M16.5 9 C16.5 13.14214 13.14214 16.5 9 16.5 C4.85786 16.5 1.5 13.14214 1.5 9 C1.5 4.85786 4.85786 1.5 9 1.5 C13.14214 1.5 16.5 4.85786 16.5 9 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6.8175 6.75 C6.99383 6.24875 7.34186 5.82608 7.79997 5.55685 C8.25807 5.28762 8.79667 5.1892 9.32038 5.27903 C9.84409 5.36886 10.31911 5.64114 10.66131 6.04765 C11.0035 6.45415 11.19079 6.96864 11.19 7.5 C11.19 9 8.94 9.75 8.94 9.75 M9 12.75 L9.0075 12.75" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:4698
  back: [20, 20, <>
    <path d="M15.83333 10 L4.16667 10 M10 15.83333 L4.16667 10 L10 4.16667" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type DarkArOrderDetailGlyphName = keyof typeof glyphs;

export function DarkArOrderDetailGlyph({ name }: { name: DarkArOrderDetailGlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
