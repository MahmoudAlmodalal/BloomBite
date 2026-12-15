import { ProductDarkArGlyph } from "./product-dark-ar-glyphs";
import { darkGlyphs } from "./product-dark-glyphs";

// Vector paths and paints from the Figma Arabic Product details 260:259.
const glyphs = {
  // Figma 260:274
  back: [22, 22, <>
    <path d="M17.41667 11 L4.58333 11 M11 17.41667 L4.58333 11 L11 4.58333" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 260:277
  heart: [22, 22, <>
    <path d="M17.41667 12.83333 C18.7825 11.495 20.16667 9.89083 20.16667 7.79167 C20.16667 6.45453 19.63549 5.17217 18.69 4.22667 C17.7445 3.28117 16.46213 2.75 15.125 2.75 C13.51167 2.75 12.375 3.20833 11 4.58333 C9.625 3.20833 8.48833 2.75 6.875 2.75 C5.53787 2.75 4.2555 3.28117 3.31 4.22667 C2.36451 5.17217 1.83333 6.45453 1.83333 7.79167 C1.83333 9.9 3.20833 11.50417 4.58333 12.83333 L11 19.25 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 260:280
  share: [22, 22, <>
    <path d="M19.25 4.58333 C19.25 6.10212 18.01878 7.33333 16.5 7.33333 C14.98122 7.33333 13.75 6.10212 13.75 4.58333 C13.75 3.06455 14.98122 1.83333 16.5 1.83333 C18.01878 1.83333 19.25 3.06455 19.25 4.58333 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8.25 11 C8.25 12.51878 7.01878 13.75 5.5 13.75 C3.98122 13.75 2.75 12.51878 2.75 11 C2.75 9.48122 3.98122 8.25 5.5 8.25 C7.01878 8.25 8.25 9.48122 8.25 11 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M19.25 17.41667 C19.25 18.93545 18.01878 20.16667 16.5 20.16667 C14.98122 20.16667 13.75 18.93545 13.75 17.41667 C13.75 15.89788 14.98122 14.66667 16.5 14.66667 C18.01878 14.66667 19.25 15.89788 19.25 17.41667 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M7.87417 12.38417 L14.135 16.0325 M14.12583 5.9675 L7.87417 9.61583" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 260:290
  popular: [14, 14, <>
    <path d="M4.95833 8.45833 C5.34511 8.45833 5.71604 8.30469 5.98953 8.0312 C6.26302 7.75771 6.41667 7.38677 6.41667 7 C6.41667 6.195 6.125 5.83333 5.83333 5.25 C5.20917 4.00167 5.705 2.8875 7 1.75 C7.29167 3.20833 8.16667 4.60833 9.33333 5.54167 C10.5 6.475 11.08333 7.58333 11.08333 8.75 C11.08333 9.28623 10.97772 9.81721 10.77251 10.31262 C10.5673 10.80804 10.26653 11.25818 9.88735 11.63735 C9.50818 12.01652 9.05804 12.3173 8.56262 12.52251 C8.06721 12.72771 7.53623 12.83333 7 12.83333 C6.46377 12.83333 5.93279 12.72771 5.43738 12.52251 C4.94196 12.3173 4.49182 12.01652 4.11265 11.63735 C3.73347 11.25818 3.4327 10.80804 3.22749 10.31262 C3.02229 9.81721 2.91667 9.28623 2.91667 8.75 C2.91667 8.07917 3.1675 7.41417 3.5 7 C3.5 7.38677 3.65365 7.75771 3.92714 8.0312 C4.20063 8.30469 4.57156 8.45833 4.95833 8.45833 Z" fill="none" stroke="#ec0800" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 260:306
  star: [16, 16, <>
    <path d="M8 1.33333 L10.06667 5.53333 L14.66667 6.2 L11.33333 9.46667 L12.13333 14 L8 11.86667 L3.86667 14 L4.66667 9.46667 L1.33333 6.2 L5.93333 5.53333 Z" fill="#f59e0b" />
  </>],
  // Figma 260:300
  time: [16, 16, <>
    <path d="M14.66667 8 C14.66667 11.6819 11.6819 14.66667 8 14.66667 C4.3181 14.66667 1.33333 11.6819 1.33333 8 C1.33333 4.3181 4.3181 1.33333 8 1.33333 C11.6819 1.33333 14.66667 4.3181 14.66667 8 Z" fill="none" stroke="#22c55e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8 4 L8 8 L10.66667 9.33333" fill="none" stroke="#22c55e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 260:326
  restaurantArrow: [18, 18, <>
    <path d="M11.25 13.5 L6.75 9 L11.25 4.5" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 260:320
  verified: [11, 11, <>
    <path d="M9.16667 2.75 L4.125 7.79167 L1.83333 5.5" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 260:314
  chef: [18, 18, <>
    <path d="M12.75 15.75 C12.94891 15.75 13.13968 15.67098 13.28033 15.53033 C13.42098 15.38968 13.5 15.19891 13.5 15 L13.5 10.9875 C13.5 10.64475 13.737 10.3545 14.04525 10.20675 C14.68348 9.90229 15.19365 9.38216 15.48572 8.73817 C15.77779 8.09417 15.83299 7.3677 15.64157 6.68697 C15.45015 6.00624 15.02442 5.415 14.43951 5.01761 C13.85461 4.62021 13.14813 4.44221 12.44475 4.515 C12.15507 3.84166 11.6744 3.26797 11.06218 2.86488 C10.44995 2.46178 9.73301 2.24696 9 2.24696 C8.26699 2.24696 7.55005 2.46178 6.93782 2.86488 C6.32559 3.26797 5.84493 3.84166 5.55525 4.515 C4.85219 4.44272 4.14618 4.62098 3.5617 5.01835 C2.97722 5.41573 2.55181 6.0067 2.36046 6.68708 C2.16912 7.36745 2.22413 8.09354 2.5158 8.73731 C2.80747 9.38109 3.31707 9.90122 3.95475 10.206 C4.263 10.3545 4.5 10.64475 4.5 10.98675 L4.5 15 C4.5 15.19891 4.57902 15.38968 4.71967 15.53033 C4.86032 15.67098 5.05109 15.75 5.25 15.75 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M4.5 12.75 L13.5 12.75" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 260:332
  small: [26, 26, <>
    <path d="M23.83333 13 C23.83333 18.98308 18.98308 23.83333 13 23.83333 C7.01691 23.83333 2.16667 18.98308 2.16667 13 C2.16667 7.01691 7.01691 2.16667 13 2.16667 C18.98308 2.16667 23.83333 7.01691 23.83333 13 Z" fill="none" stroke="#f59933" strokeWidth="1.6" strokeLinecap="butt" strokeLinejoin="miter" />
    <path d="M21.125 13 C21.125 17.48731 17.48731 21.125 13 21.125 C8.51269 21.125 4.875 17.48731 4.875 13 C4.875 8.51269 8.51269 4.875 13 4.875 C17.48731 4.875 21.125 8.51269 21.125 13 Z" fill="none" stroke="#f59933" strokeWidth="1.6" strokeLinecap="butt" strokeLinejoin="miter" />
    <path d="M13 4.875 L13 21.125 M4.875 13 L21.125 13 M7.25833 7.25833 L18.74167 18.74167 M18.74167 7.25833 L7.25833 18.74167" fill="none" stroke="#f59933" strokeWidth="1.6" strokeLinecap="butt" strokeLinejoin="miter" />
  </>],
  // Figma 260:340
  medium: [32, 32, <>
    <path d="M29.33333 16 C29.33333 23.3638 23.3638 29.33333 16 29.33333 C8.6362 29.33333 2.66667 23.3638 2.66667 16 C2.66667 8.6362 8.6362 2.66667 16 2.66667 C23.3638 2.66667 29.33333 8.6362 29.33333 16 Z" fill="none" stroke="#f59933" strokeWidth="1.6" strokeLinecap="butt" strokeLinejoin="miter" />
    <path d="M26 16 C26 21.52285 21.52285 26 16 26 C10.47715 26 6 21.52285 6 16 C6 10.47715 10.47715 6 16 6 C21.52285 6 26 10.47715 26 16 Z" fill="none" stroke="#f59933" strokeWidth="1.6" strokeLinecap="butt" strokeLinejoin="miter" />
    <path d="M16 6 L16 26 M6 16 L26 16 M8.93333 8.93333 L23.06667 23.06667 M23.06667 8.93333 L8.93333 23.06667" fill="none" stroke="#f59933" strokeWidth="1.6" strokeLinecap="butt" strokeLinejoin="miter" />
  </>],
  // Figma 260:351
  large: [38, 38, <>
    <path d="M34.83333 19 C34.83333 27.74451 27.74451 34.83333 19 34.83333 C10.25549 34.83333 3.16667 27.74451 3.16667 19 C3.16667 10.25549 10.25549 3.16667 19 3.16667 C27.74451 3.16667 34.83333 10.25549 34.83333 19 Z" fill="none" stroke="#f59933" strokeWidth="1.6" strokeLinecap="butt" strokeLinejoin="miter" />
    <path d="M30.875 19 C30.875 25.55838 25.55838 30.875 19 30.875 C12.44162 30.875 7.125 25.55838 7.125 19 C7.125 12.44162 12.44162 7.125 19 7.125 C25.55838 7.125 30.875 12.44162 30.875 19 Z" fill="none" stroke="#f59933" strokeWidth="1.6" strokeLinecap="butt" strokeLinejoin="miter" />
    <path d="M19 7.125 L19 30.875 M7.125 19 L30.875 19 M10.60833 10.60833 L27.39167 27.39167 M27.39167 10.60833 L10.60833 27.39167" fill="none" stroke="#f59933" strokeWidth="1.6" strokeLinecap="butt" strokeLinejoin="miter" />
  </>],
  // Figma 260:360
  crispy: [28, 11, <>
    <path d="M1.4 6.1875 C9.8 1.60417 18.2 1.60417 26.6 6.1875 L26.6 8.9375 C18.2 9.85417 9.8 9.85417 1.4 8.9375 Z" fill="none" stroke="#f59933" strokeWidth="1.8" strokeLinecap="butt" strokeLinejoin="miter" />
  </>],
  // Figma 260:365
  classic: [28, 11, <>
    <path d="M1.4 8.25 C9.8 3.66667 18.2 3.66667 26.6 8.25 L26.6 8.9375 C18.2 9.85417 9.8 9.85417 1.4 8.9375 Z" fill="none" stroke="#f59933" strokeWidth="1.8" strokeLinecap="butt" strokeLinejoin="miter" />
  </>],
  // Figma 260:373
  thin: [28, 11, <>
    <path d="M1.4 9.625 C9.8 5.04167 18.2 5.04167 26.6 9.625 L26.6 8.9375 C18.2 9.85417 9.8 9.85417 1.4 8.9375 Z" fill="none" stroke="#f59933" strokeWidth="1.8" strokeLinecap="butt" strokeLinejoin="miter" />
  </>],
  // Figma 260:349
  check: [12, 12, <>
    <path d="M10 3 L4.5 8.5 L2 6" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 260:385
  extra: [16, 16, <>
    <path d="M3.33333 8 L12.66667 8 M8 3.33333 L8 12.66667" fill="none" stroke="#ec0800" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 260:412
  info: [22, 22, <>
    <path d="M20.16667 11 C20.16667 16.06261 16.06261 20.16667 11 20.16667 C5.93739 20.16667 1.83333 16.06261 1.83333 11 C1.83333 5.93739 5.93739 1.83333 11 1.83333 C16.06261 1.83333 20.16667 5.93739 20.16667 11 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M11 14.66667 L11 11 M11 7.33333 L11.00917 7.33333" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 260:418
  calories: [22, 22, <>
    <path d="M7.79167 13.29167 C8.39945 13.29167 8.98235 13.05022 9.41212 12.62045 C9.84189 12.19068 10.08333 11.60779 10.08333 11 C10.08333 9.735 9.625 9.16667 9.16667 8.25 C8.18583 6.28833 8.965 4.5375 11 2.75 C11.45833 5.04167 12.83333 7.24167 14.66667 8.70833 C16.5 10.175 17.41667 11.91667 17.41667 13.75 C17.41667 14.59265 17.2507 15.42705 16.92823 16.20555 C16.60576 16.98406 16.13311 17.69143 15.53727 18.28727 C14.94143 18.88311 14.23406 19.35576 13.45555 19.67823 C12.67705 20.00069 11.84265 20.16667 11 20.16667 C10.15735 20.16667 9.32295 20.00069 8.54445 19.67823 C7.76594 19.35576 7.05857 18.88311 6.46273 18.28727 C5.86689 17.69143 5.39424 16.98406 5.07177 16.20555 C4.74931 15.42705 4.58333 14.59265 4.58333 13.75 C4.58333 12.69583 4.9775 11.65083 5.5 11 C5.5 11.60779 5.74144 12.19068 6.17121 12.62045 C6.60098 13.05022 7.18388 13.29167 7.79167 13.29167 Z" fill="none" stroke="#f59933" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 260:424
  more: [18, 18, <>
    <path d="M11.25 13.5 L6.75 9 L11.25 4.5" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 260:431
  reviews: [16, 16, <>
    <path d="M10 12 L6 8 L10 4" fill="none" stroke="#ec0800" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 260:436
  minus: [20, 20, <>
    <path d="M4.16667 10 L15.83333 10" fill="none" stroke="#ec0800" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 260:439
  plus: [20, 20, <>
    <path d="M4.16667 10 L15.83333 10 M10 4.16667 L10 15.83333" fill="none" stroke="#ec0800" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  // Figma 260:448
  cart: [24, 24, <>
    <path d="M9 21 C9 21.55228 8.55228 22 8 22 C7.44772 22 7 21.55228 7 21 C7 20.44772 7.44772 20 8 20 C8.55228 20 9 20.44772 9 21 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M20 21 C20 21.55228 19.55228 22 19 22 C18.44772 22 18 21.55228 18 21 C18 20.44772 18.44772 20 19 20 C19.55228 20 20 20.44772 20 21 Z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M2.05 2.05 L4.05 2.05 L6.71 14.47 C6.80758 14.92486 7.06067 15.33148 7.42571 15.61986 C7.79075 15.90824 8.24491 16.06035 8.71 16.05 L18.49 16.05 C18.94518 16.04926 19.38648 15.89329 19.74103 15.60784 C20.09557 15.32238 20.34214 14.92453 20.44 14.48 L22.09 7.05 L5.12 7.05" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const;

export type ProductGlyphName = keyof typeof glyphs;

export function ProductGlyph({ name, dark = false, locale = "en" }: { locale?: "ar" | "en"; dark?: boolean; name: ProductGlyphName }) {
  if (dark && locale === "ar") return <ProductDarkArGlyph name={name} />;
  const [width, height, paths] = (dark ? darkGlyphs : glyphs)[name];
  return <svg data-source-dark={dark || undefined} width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
