import { RestaurantDarkArGlyph } from "./restaurant-dark-ar-glyphs";
import { darkGlyphs } from "./restaurant-dark-glyphs";

// Vector paths and paints from the Figma Arabic Restaurant 180:808.
const glyphs = {
  // Figma 180:835
  back: [20, 20, <>
    <path d="M4.16667 10 L15.83333 10 M10 4.16667 L15.83333 10 L10 15.83333" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 180:825
  favorite: [20, 20, <>
    <path d="M15.83333 11.66667 C17.075 10.45 18.33333 8.99167 18.33333 7.08333 C18.33333 5.86776 17.85045 4.70197 16.99091 3.84243 C16.13136 2.98289 14.96557 2.5 13.75 2.5 C12.28333 2.5 11.25 2.91667 10 4.16667 C8.75 2.91667 7.71667 2.5 6.25 2.5 C5.03442 2.5 3.86864 2.98289 3.00909 3.84243 C2.14955 4.70197 1.66667 5.86776 1.66667 7.08333 C1.66667 9 2.91667 10.45833 4.16667 11.66667 L10 17.5 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 180:828
  share: [20, 20, <>
    <path d="M3.33333 10 L3.33333 16.66667 C3.33333 17.10869 3.50893 17.53262 3.82149 17.84518 C4.13405 18.15774 4.55797 18.33333 5 18.33333 L15 18.33333 C15.44203 18.33333 15.86595 18.15774 16.17851 17.84518 C16.49107 17.53262 16.66667 17.10869 16.66667 16.66667 L16.66667 10 M13.33333 5 L10 1.66667 L6.66667 5 M10 1.66667 L10 12.5" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 180:831
  search: [20, 20, <>
    <path d="M15.83333 9.16667 C15.83333 12.84856 12.84856 15.83333 9.16667 15.83333 C5.48477 15.83333 2.5 12.84856 2.5 9.16667 C2.5 5.48477 5.48477 2.5 9.16667 2.5 C12.84856 2.5 15.83333 5.48477 15.83333 9.16667 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M17.5 17.5 L13.91667 13.91667" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 180:848
  delivery: [16, 16, <>
    <path d="M6 11.66667 C6 12.95533 4.95533 14 3.66667 14 C2.378 14 1.33333 12.95533 1.33333 11.66667 C1.33333 10.378 2.378 9.33333 3.66667 9.33333 C4.95533 9.33333 6 10.378 6 11.66667 Z" fill="none" stroke="#15803d" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M14.66667 11.66667 C14.66667 12.95533 13.622 14 12.33333 14 C11.04467 14 10 12.95533 10 11.66667 C10 10.378 11.04467 9.33333 12.33333 9.33333 C13.622 9.33333 14.66667 10.378 14.66667 11.66667 Z" fill="none" stroke="#15803d" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M10 4 C10.17681 4 10.34638 3.92976 10.4714 3.80474 C10.59643 3.67971 10.66667 3.51014 10.66667 3.33333 C10.66667 3.15652 10.59643 2.98695 10.4714 2.86193 C10.34638 2.7369 10.17681 2.66667 10 2.66667 C9.82319 2.66667 9.65362 2.7369 9.5286 2.86193 C9.40357 2.98695 9.33333 3.15652 9.33333 3.33333 C9.33333 3.51014 9.40357 3.67971 9.5286 3.80474 C9.65362 3.92976 9.82319 4 10 4 Z M8 11.66667 L8 9.33333 L6 7.33333 L8.66667 5.33333 L10 7.33333 L11.33333 7.33333" fill="none" stroke="#15803d" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 180:857
  clock: [16, 16, <>
    <path d="M14.66667 8 C14.66667 11.6819 11.6819 14.66667 8 14.66667 C4.3181 14.66667 1.33333 11.6819 1.33333 8 C1.33333 4.3181 4.3181 1.33333 8 1.33333 C11.6819 1.33333 14.66667 4.3181 14.66667 8 Z" fill="none" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8 4 L8 8 L10.66667 9.33333" fill="none" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 180:865
  star: [16, 16, <>
    <path d="M8 1.33333 L10.06 5.50667 L14.66667 6.18 L11.33333 9.42667 L12.12 14.01333 L8 11.84667 L3.88 14.01333 L4.66667 9.42667 L1.33333 6.18 L5.94 5.50667 Z" fill="#f59e0b" />
  </>],
  // Figma 180:868
  reviewArrow: [12, 12, <>
    <path d="M7.5 9 L4.5 6 L7.5 3" fill="none" stroke="#ec0800" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 180:872
  offerArrow: [18, 18, <>
    <path d="M11.25 13.5 L6.75 9 L11.25 4.5" fill="none" stroke="#ec0800" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 180:878
  percent: [16, 16, <>
    <path d="M12.66667 3.33333 L3.33333 12.66667" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6 4.33333 C6 5.25381 5.25381 6 4.33333 6 C3.41286 6 2.66667 5.25381 2.66667 4.33333 C2.66667 3.41286 3.41286 2.66667 4.33333 2.66667 C5.25381 2.66667 6 3.41286 6 4.33333 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M13.33333 11.66667 C13.33333 12.58714 12.58714 13.33333 11.66667 13.33333 C10.74619 13.33333 10 12.58714 10 11.66667 C10 10.74619 10.74619 10 11.66667 10 C12.58714 10 13.33333 10.74619 13.33333 11.66667 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 180:913
  flame: [12, 12, <>
    <path d="M4.25 7.25 C4.58152 7.25 4.89946 7.1183 5.13388 6.88388 C5.3683 6.64946 5.5 6.33152 5.5 6 C5.5 5.31 5.25 5 5 4.5 C4.465 3.43 4.89 2.475 6 1.5 C6.25 2.75 7 3.95 8 4.75 C9 5.55 9.5 6.5 9.5 7.5 C9.5 7.95963 9.40947 8.41475 9.23358 8.83939 C9.05769 9.26403 8.79988 9.64987 8.47487 9.97487 C8.14987 10.29988 7.76403 10.55769 7.33939 10.73358 C6.91475 10.90947 6.45963 11 6 11 C5.54037 11 5.08525 10.90947 4.66061 10.73358 C4.23597 10.55769 3.85013 10.29988 3.52513 9.97487 C3.20012 9.64987 2.94231 9.26403 2.76642 8.83939 C2.59053 8.41475 2.5 7.95963 2.5 7.5 C2.5 6.925 2.715 6.355 3 6 C3 6.33152 3.1317 6.64946 3.36612 6.88388 C3.60054 7.1183 3.91848 7.25 4.25 7.25 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 180:923
  bag: [20, 20, <>
    <path d="M5 1.66667 L2.5 5 L2.5 16.66667 C2.5 17.10869 2.67559 17.53262 2.98816 17.84518 C3.30072 18.15774 3.72464 18.33333 4.16667 18.33333 L15.83333 18.33333 C16.27536 18.33333 16.69928 18.15774 17.01184 17.84518 C17.3244 17.53262 17.5 17.10869 17.5 16.66667 L17.5 5 L15 1.66667 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M2.5 5 L17.5 5 M13.33333 8.33333 C13.33333 9.21739 12.98214 10.06523 12.35702 10.69036 C11.7319 11.31548 10.88405 11.66667 10 11.66667 C9.11595 11.66667 8.2681 11.31548 7.64298 10.69036 C7.01786 10.06523 6.66667 9.21739 6.66667 8.33333" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 94:244
  add: [18, 18, <>
    <path d="M3.75 9 L14.25 9 M9 3.75 L9 14.25" fill="none" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type RestaurantGlyphName = keyof typeof glyphs;

export function RestaurantGlyph({ name, dark = false, locale = "en" }: { locale?: "ar" | "en"; dark?: boolean; name: RestaurantGlyphName }) {
  if (dark && locale === "ar" && name !== "add") return <RestaurantDarkArGlyph name={name} />;
  const [width, height, paths] = (dark ? darkGlyphs : glyphs)[name];
  return <svg data-source-dark={dark || undefined} width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
