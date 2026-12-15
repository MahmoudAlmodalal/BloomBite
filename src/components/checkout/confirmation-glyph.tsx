import { ConfirmationDarkArGlyph } from "./confirmation-dark-ar-glyph";
import { darkConfirmationGlyphs } from "./confirmation-dark-glyphs";

// Vector paths and paints from Figma Arabic Order confirmed 261:543.
const glyphs = {
  // Figma 266:308
  close: [20, 20, <>
    <path d="M15 5 L5 15 M5 5 L15 15" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 266:311
  share: [20, 20, <>
    <path d="M17.5 4.16667 C17.5 5.54738 16.38071 6.66667 15 6.66667 C13.61929 6.66667 12.5 5.54738 12.5 4.16667 C12.5 2.78595 13.61929 1.66667 15 1.66667 C16.38071 1.66667 17.5 2.78595 17.5 4.16667 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M7.5 10 C7.5 11.38071 6.38071 12.5 5 12.5 C3.61929 12.5 2.5 11.38071 2.5 10 C2.5 8.61929 3.61929 7.5 5 7.5 C6.38071 7.5 7.5 8.61929 7.5 10 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M17.5 15.83333 C17.5 17.21404 16.38071 18.33333 15 18.33333 C13.61929 18.33333 12.5 17.21404 12.5 15.83333 C12.5 14.45262 13.61929 13.33333 15 13.33333 C16.38071 13.33333 17.5 14.45262 17.5 15.83333 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M7.15833 11.25833 L12.85 14.575 M12.84167 5.425 L7.15833 8.74167" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 274:1479
  success: [44, 44, <>
    <path d="M9.9 23.1 L18.7 31.9 L35.2 13.2" fill="none" stroke="#ffffff" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 266:391
  stageHome: [18, 18, <>
    <path d="M2.25 7.125 L9 2.25 L15.75 7.125 L15.75 15 C15.75 15.19891 15.67098 15.38968 15.53033 15.53033 C15.38968 15.67098 15.19891 15.75 15 15.75 L11.25 15.75 L11.25 11.25 L6.75 11.25 L6.75 15.75 L3 15.75 C2.80109 15.75 2.61032 15.67098 2.46967 15.53033 C2.32902 15.38968 2.25 15.19891 2.25 15 Z" fill="none" stroke="#6b7280" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 266:382
  bike: [18, 18, <>
    <path d="M16.5 13.125 C16.5 14.57475 15.32475 15.75 13.875 15.75 C12.42525 15.75 11.25 14.57475 11.25 13.125 C11.25 11.67525 12.42525 10.5 13.875 10.5 C15.32475 10.5 16.5 11.67525 16.5 13.125 Z" fill="none" stroke="#6b7280" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6.75 13.125 C6.75 14.57475 5.57475 15.75 4.125 15.75 C2.67525 15.75 1.5 14.57475 1.5 13.125 C1.5 11.67525 2.67525 10.5 4.125 10.5 C5.57475 10.5 6.75 11.67525 6.75 13.125 Z" fill="none" stroke="#6b7280" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M12 3.75 C12 4.16421 11.66421 4.5 11.25 4.5 C10.83579 4.5 10.5 4.16421 10.5 3.75 C10.5 3.33579 10.83579 3 11.25 3 C11.66421 3 12 3.33579 12 3.75 Z" fill="none" stroke="#6b7280" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M9 13.125 L9 10.5 L6.75 8.25 L9.75 6 L11.25 8.25 L12.75 8.25" fill="none" stroke="#6b7280" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 266:374
  chef: [18, 18, <>
    <path d="M12.75 15.75 C12.94891 15.75 13.13968 15.67098 13.28033 15.53033 C13.42098 15.38968 13.5 15.19891 13.5 15 L13.5 10.9875 C13.5 10.64475 13.737 10.3545 14.04525 10.20675 C14.68348 9.90229 15.19365 9.38216 15.48572 8.73817 C15.77779 8.09417 15.83299 7.3677 15.64157 6.68697 C15.45015 6.00624 15.02442 5.415 14.43951 5.01761 C13.85461 4.62021 13.14813 4.44221 12.44475 4.515 C12.15507 3.84166 11.6744 3.26797 11.06218 2.86488 C10.44995 2.46178 9.73301 2.24696 9 2.24696 C8.26699 2.24696 7.55005 2.46178 6.93782 2.86488 C6.32559 3.26797 5.84493 3.84166 5.55525 4.515 C4.85219 4.44272 4.14618 4.62098 3.5617 5.01835 C2.97722 5.41573 2.55181 6.0067 2.36046 6.68708 C2.16912 7.36745 2.22413 8.09354 2.5158 8.73731 C2.80747 9.38109 3.31707 9.90122 3.95475 10.206 C4.263 10.3545 4.5 10.64475 4.5 10.98675 L4.5 15 C4.5 15.19891 4.57902 15.38968 4.71967 15.53033 C4.86032 15.67098 5.05109 15.75 5.25 15.75 Z" fill="none" stroke="#ec0800" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M4.5 12.75 L13.5 12.75" fill="none" stroke="#ec0800" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 266:368
  done: [18, 18, <>
    <path d="M15 4.5 L6.75 12.75 L3 9" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 266:397
  note: [18, 18, <>
    <path d="M5.925 15 C7.35643 15.73429 9.00306 15.93318 10.56817 15.56083 C12.13327 15.18848 13.51392 14.26937 14.46132 12.96913 C15.40872 11.6689 15.86056 10.07303 15.73544 8.46912 C15.61031 6.86521 14.91644 5.35873 13.77886 4.22114 C12.64127 3.08356 11.13479 2.38969 9.53088 2.26456 C7.92697 2.13944 6.3311 2.59129 5.03086 3.53869 C3.73063 4.48609 2.81152 5.86673 2.43917 7.43183 C2.06682 8.99694 2.26571 10.64357 3 12.075 L1.5 16.5 Z" fill="none" stroke="#ec0800" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 266:402
  track: [20, 20, <>
    <path d="M16.66667 8.33333 C16.66667 12.49167 12.05 16.825 10.5 18.16667 C10.35575 18.27485 10.18031 18.33333 10 18.33333 C9.81969 18.33333 9.64425 18.27485 9.5 18.16667 C7.95 16.825 3.33333 12.49167 3.33333 8.33333 C3.33333 6.56522 4.03571 4.86953 5.28595 3.61929 C6.5362 2.36905 8.23189 1.66667 10 1.66667 C11.76811 1.66667 13.4638 2.36905 14.71405 3.61929 C15.96429 4.86953 16.66667 6.56522 16.66667 8.33333 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M12.5 8.33333 C12.5 9.71405 11.38071 10.83333 10 10.83333 C8.61929 10.83333 7.5 9.71405 7.5 8.33333 C7.5 6.95262 8.61929 5.83333 10 5.83333 C11.38071 5.83333 12.5 6.95262 12.5 8.33333 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 266:407
  home: [18, 18, <>
    <path d="M2.25 7.125 L9 2.25 L15.75 7.125 L15.75 15 C15.75 15.19891 15.67098 15.38968 15.53033 15.53033 C15.38968 15.67098 15.19891 15.75 15 15.75 L11.25 15.75 L11.25 11.25 L6.75 11.25 L6.75 15.75 L3 15.75 C2.80109 15.75 2.61032 15.67098 2.46967 15.53033 C2.32902 15.38968 2.25 15.19891 2.25 15 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type ConfirmationGlyphName = keyof typeof glyphs;

export function ConfirmationGlyph({ name, dark = false, arDark }: { arDark?: boolean; name: ConfirmationGlyphName; dark?: boolean }) {
  if (arDark) return <ConfirmationDarkArGlyph name={name} />;
  const [width, height, paths] = (dark ? darkConfirmationGlyphs : glyphs)[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
