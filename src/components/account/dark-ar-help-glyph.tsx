// Vectors and paints from Figma Arabic Dark Account.
const glyphs = {
  // Figma 338:5709
  search: [20, 20, <>
    <path d="M15.83333 9.16667 C15.83333 12.84856 12.84856 15.83333 9.16667 15.83333 C5.48477 15.83333 2.5 12.84856 2.5 9.16667 C2.5 5.48477 5.48477 2.5 9.16667 2.5 C12.84856 2.5 15.83333 5.48477 15.83333 9.16667 Z" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M17.5 17.5 L13.91667 13.91667" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:5728
  chat: [20, 20, <>
    <path d="M6.58333 16.66667 C8.17381 17.48255 10.0034 17.70354 11.74241 17.28981 C13.48141 16.87609 15.01546 15.85486 16.06813 14.41015 C17.12079 12.96544 17.62285 11.19226 17.48382 9.41013 C17.34479 7.62801 16.57382 5.95414 15.30984 4.69016 C14.04586 3.42618 12.37199 2.65521 10.58987 2.51618 C8.80774 2.37715 7.03456 2.87921 5.58985 3.93187 C4.14514 4.98454 3.12391 6.51859 2.71019 8.25759 C2.29646 9.9966 2.51745 11.82619 3.33333 13.41667 L1.66667 18.33333 Z" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:5722
  phone: [20, 20, <>
    <path d="M18.33333 14.1 L18.33333 16.6 C18.33428 16.83208 18.28674 17.06181 18.19376 17.27446 C18.10078 17.4871 17.96442 17.67799 17.7934 17.83489 C17.62238 17.99179 17.42048 18.11124 17.20062 18.18559 C16.98077 18.25994 16.74781 18.28756 16.51667 18.26667 C13.95236 17.98803 11.48917 17.11179 9.325 15.70833 C7.31152 14.42889 5.60445 12.72181 4.325 10.70833 C2.91665 8.53434 2.0402 6.05916 1.76667 3.48333 C1.74584 3.25289 1.77323 3.02063 1.84708 2.80135 C1.92094 2.58207 2.03964 2.38057 2.19564 2.20968 C2.35163 2.03879 2.5415 1.90226 2.75316 1.80877 C2.96481 1.71528 3.19362 1.66688 3.425 1.66667 L5.925 1.66667 C6.32942 1.66269 6.72149 1.8059 7.02813 2.06961 C7.33478 2.33332 7.53506 2.69954 7.59167 3.1 C7.7 3.9 7.89167 4.68333 8.175 5.44167 C8.28712 5.73994 8.31139 6.0641 8.24492 6.37573 C8.17846 6.68737 8.02405 6.97343 7.8 7.2 L6.74167 8.25833 C7.92796 10.34462 9.65538 12.07204 11.74167 13.25833 L12.8 12.2 C13.02657 11.97595 13.31263 11.82154 13.62427 11.75508 C13.9359 11.68862 14.26006 11.71288 14.55833 11.825 C15.31667 12.10833 16.1 12.3 16.9 12.40833 C17.30481 12.46544 17.6745 12.66934 17.93878 12.98125 C18.20305 13.29315 18.34347 13.69131 18.33333 14.1 Z" fill="none" stroke="#6ee7a0" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:5715
  mail: [20, 20, <>
    <path d="M3.33333 3.33333 L16.66667 3.33333 C17.58714 3.33333 18.33333 4.07953 18.33333 5 L18.33333 15 C18.33333 15.92047 17.58714 16.66667 16.66667 16.66667 L3.33333 16.66667 C2.41286 16.66667 1.66667 15.92047 1.66667 15 L1.66667 5 C1.66667 4.07953 2.41286 3.33333 3.33333 3.33333 Z" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M18.33333 5.83333 L10 10 L1.66667 5.83333" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:5736
  down: [18, 18, <>
    <path d="M4.5 6.75 L9 11.25 L13.5 6.75" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:5756
  chevron: [18, 18, <>
    <path d="M11.25 13.5 L6.75 9 L11.25 4.5" fill="none" stroke="#ecedef" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 338:5762
  receipt: [20, 20, <>
    <path d="M3.33333 1.66667 L3.33333 18.33333 L5 17.5 L6.66667 18.33333 L8.33333 17.5 L10 18.33333 L11.66667 17.5 L13.33333 18.33333 L15 17.5 L16.66667 18.33333 L16.66667 1.66667 L15 2.5 L13.33333 1.66667 L11.66667 2.5 L10 1.66667 L8.33333 2.5 L6.66667 1.66667 L5 2.5 Z" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6.66667 6.66667 L13.33333 6.66667 M6.66667 10 L13.33333 10" fill="none" stroke="#e5342a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type DarkArHelpGlyphName = keyof typeof glyphs;

export function DarkArHelpGlyph({ name }: { name: DarkArHelpGlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
