// Vector paths and paints from the Figma English Profile 357:5606.
import type { ReactElement } from "react";

const glyphs = {
  user: [20, 20, <path key="pu1" d="M14.1667 10 C14.1667 13.2217 11.5549 15.8333 8.33333 15.8333 C5.11177 15.8333 2.5 13.2217 2.5 10 C2.5 6.77834 5.11177 4.16667 8.33333 4.16667 C11.5549 4.16667 14.1667 6.77834 14.1667 10 Z M5 17.5 C5 14.4624 7.46243 12 10.5 12" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />],
  globe: [20, 20, <path key="pg1" d="M16.6667 8.33333 C16.6667 11.7353 13.902 14.5 10.5 14.5 C7.09799 14.5 4.33333 11.7353 4.33333 8.33333 C4.33333 4.93134 7.09799 2.16667 10.5 2.16667 C13.902 2.16667 16.6667 4.93134 16.6667 8.33333 Z M4.33333 8.33333 L16.6667 8.33333 M10.5 2.16667 C12.0833 3.75 12.8333 5.75 12.8333 8.33333 C12.8333 10.9167 12.0833 12.9167 10.5 14.5 C8.91667 12.9167 8.16667 10.9167 8.16667 8.33333 C8.16667 5.75 8.91667 3.75 10.5 2.16667 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />],
  moon: [20, 20, <path key="pm1" d="M15.8333 11.6667 C14.3333 13.1667 12.1667 14.1667 9.91667 14.1667 C6.16667 14.1667 3 11 3 7.25 C3 5 3.91667 2.91667 5.5 1.41667 C4.66667 2.41667 4.16667 3.66667 4.16667 5 C4.16667 8.5 7 11.3333 10.5 11.3333 C12.5 11.3333 14.25 10.4167 15.8333 11.6667 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />],
  mail: [20, 20, <path key="pm2" d="M16.6667 5 L3.33333 5 C2.41286 5 1.66667 5.74619 1.66667 6.66667 L1.66667 13.3333 C1.66667 14.2538 2.41286 15 3.33333 15 L16.6667 15 C17.5871 15 18.3333 14.2538 18.3333 13.3333 L18.3333 6.66667 C18.3333 5.74619 17.5871 5 16.6667 5 Z M1.66667 6.66667 L10 10.8333 L18.3333 6.66667" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />],
  logout: [20, 20, <path key="pl1" d="M13.3333 10 L1.66667 10 M10 4.16667 L15.8333 10 L10 15.8333 M13.3333 1.66667 L16.6667 1.66667 C17.5871 1.66667 18.3333 2.41286 18.3333 3.33333 L18.3333 16.6667 C18.3333 17.5871 17.5871 18.3333 16.6667 18.3333 L13.3333 18.3333" fill="none" stroke="#b91c1c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />],
  trash: [20, 20, <path key="pt1" d="M2.5 5 L17.5 5 M6.66667 5 L6.66667 3.33333 C6.66667 2.41286 7.41286 1.66667 8.33333 1.66667 L11.6667 1.66667 C12.5871 1.66667 13.3333 2.41286 13.3333 3.33333 L13.3333 5 M15 5 L14.1667 16.6667 C14.1667 17.5871 13.4205 18.3333 12.5 18.3333 L7.5 18.3333 C6.57953 18.3333 5.83333 17.5871 5.83333 16.6667 L5 5" fill="none" stroke="#b91c1c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />],
  chevron: [18, 18, <path key="p1" d="M11.25 13.5 L6.75 9 L11.25 4.5" fill="none" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />],
  bell: [22, 22, <>
    <path key="p2" d="M18.3333 15.5833 H3.66667 C5.86667 13.3833 7.33333 11.1833 7.33333 6.41667 C7.33333 3.58333 8.98333 1.83333 11 1.83333 C13.0167 1.83333 14.6667 3.58333 14.6667 6.41667 C14.6667 11.1833 16.1333 13.3833 18.3333 15.5833 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path key="p3" d="M9.35 19.4333 C10.7067 19.89 12.34 19.89 13.6967 19.4333" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  edit: [22, 22, <path key="p4" d="M13.75 3.66667 C14.2368 3.17989 14.9029 2.9053 15.5833 2.9053 C16.2638 2.9053 16.9299 3.17989 17.4167 3.66667 C17.9034 4.15345 18.178 4.81953 18.178 5.5 C18.178 6.18047 17.9034 6.84655 17.4167 7.33333 L6.41667 18.3333 L2.75 18.3333 L2.75 14.6667 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />],
  orders: [26, 26, <>
    <path key="p5" d="M8.66667 3.25 L17.3333 3.25 C18.5315 3.25 19.5 4.21855 19.5 5.41667 L19.5 20.5833 C19.5 21.7815 18.5315 22.75 17.3333 22.75 L8.66667 22.75 C7.46855 22.75 6.5 21.7815 6.5 20.5833 L6.5 5.41667 C6.5 4.21855 7.46855 3.25 8.66667 3.25 Z" fill="none" stroke="#ec0800" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path key="p6" d="M10.8333 8.66667 L15.1667 8.66667 M10.8333 13 L14.0833 13 M10.8333 17.3333 L15.1667 17.3333" fill="none" stroke="#ec0800" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  pin: [26, 26, <>
    <path key="p7" d="M21.6667 10.8333 C21.6667 16.0333 15.7083 21.625 13.65 23.3667 C13.4583 23.525 13.2167 23.6167 13 23.6167 C12.7833 23.6167 12.5417 23.525 12.35 23.3667 C10.2917 21.625 4.33333 16.0333 4.33333 10.8333 C4.33333 8.51812 5.26013 6.29882 6.90447 4.65447 C8.54882 3.01013 10.7681 2.08333 13 2.08333 C15.2319 2.08333 17.4512 3.01013 19.0955 4.65447 C20.7399 6.29882 21.6667 8.51812 21.6667 10.8333 Z" fill="none" stroke="#ec0800" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path key="p8" d="M16.25 10.8333 C16.25 12.6281 14.795 14.0833 13 14.0833 C11.205 14.0833 9.75 12.6281 9.75 10.8333 C9.75 9.03858 11.205 7.58333 13 7.58333 C14.795 7.58333 16.25 9.03858 16.25 10.8333 Z" fill="none" stroke="#ec0800" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  heart: [26, 26, <path key="p9" d="M21.6667 9.31667 C21.6667 13.4333 13.2167 19.8333 13.2167 19.8333 C13.2167 19.8333 4.76667 13.4333 4.76667 9.31667 C4.76667 7.36167 5.61667 5.63333 6.93333 4.4 C8.25 3.16667 10.1 2.6 11.9167 2.96667 C12.5667 3.11667 13.2167 3.41667 13.2167 3.41667 C13.2167 3.41667 13.8667 3.11667 14.5167 2.96667 C16.3333 2.6 18.1833 3.16667 19.5 4.4 C20.8167 5.63333 21.6667 7.36167 21.6667 9.31667 Z" fill="none" stroke="#ec0800" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />],
  bag: [22, 22, <>
    <path key="p10" d="M4.58333 4.58333 L17.4167 4.58333 L18.3333 18.3333 C18.3333 19.3459 17.5125 20.1667 16.5 20.1667 L5.5 20.1667 C4.48748 20.1667 3.66667 19.3459 3.66667 18.3333 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path key="p11" d="M14.6667 7.33333 L14.6667 5.5 C14.6667 4.48748 14.2569 3.51613 13.5366 2.79582 C12.8163 2.07551 11.8449 1.66667 10.8333 1.66667 C9.8218 1.66667 8.85045 2.07551 8.13014 2.79582 C7.40982 3.51613 7 4.48748 7 5.5 L7 7.33333" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  card: [22, 22, <>
    <path key="p12" d="M3.66667 4.58333 L18.3333 4.58333 C19.3459 4.58333 20.1667 5.40414 20.1667 6.41667 L20.1667 15.5833 C20.1667 16.5959 19.3459 17.4167 18.3333 17.4167 L3.66667 17.4167 C2.65414 17.4167 1.83333 16.5959 1.83333 15.5833 L1.83333 6.41667 C1.83333 5.40414 2.65414 4.58333 3.66667 4.58333 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path key="p13" d="M1.83333 9.16667 L20.1667 9.16667 M5.5 13.75 L9.16667 13.75" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  ticket: [22, 22, <>
    <path key="p14" d="M19.25 9.16667 C19.25 8.15414 18.4292 7.33333 17.4167 7.33333 L4.58333 7.33333 C3.57081 7.33333 2.75 8.15414 2.75 9.16667 L2.75 11 C3.76252 11 4.58333 11.8208 4.58333 12.8333 C4.58333 13.8459 3.76252 14.6667 2.75 14.6667 L2.75 16.5 C2.75 17.5125 3.57081 18.3333 4.58333 18.3333 L17.4167 18.3333 C18.4292 18.3333 19.25 17.5125 19.25 16.5 L19.25 14.6667 C18.2375 14.6667 17.4167 13.8459 17.4167 12.8333 C17.4167 11.8208 18.2375 11 19.25 11 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path key="p15" d="M11 7.33333 L11 9.16667 M11 14.6667 L11 18.3333 M11 11 L11 12.8333" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  bellOutline: [22, 22, <>
    <path key="p16" d="M18.3333 15.5833 H3.66667 C5.86667 13.3833 7.33333 11.1833 7.33333 6.41667 C7.33333 3.58333 8.98333 1.83333 11 1.83333 C13.0167 1.83333 14.6667 3.58333 14.6667 6.41667 C14.6667 11.1833 16.1333 13.3833 18.3333 15.5833 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path key="p17" d="M9.35 19.4333 C10.7067 19.89 12.34 19.89 13.6967 19.4333" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  settings: [22, 22, <>
    <path key="p18" d="M17.4167 11 C17.4167 7.47094 14.5291 4.58333 11 4.58333 C7.47094 4.58333 4.58333 7.47094 4.58333 11 C4.58333 14.5291 7.47094 17.4167 11 17.4167 C14.5291 17.4167 17.4167 14.5291 17.4167 11 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path key="p19" d="M12.8333 11 C12.8333 12.0125 12.0125 12.8333 11 12.8333 C9.98752 12.8333 9.16667 12.0125 9.16667 11 C9.16667 9.98752 9.98752 9.16667 11 9.16667 C12.0125 9.16667 12.8333 9.98752 12.8333 11 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  headset: [22, 22, <>
    <path key="p20" d="M17.4167 15.5833 L17.4167 9.16667 C17.4167 7.47094 16.7413 5.84592 13.5 4.58333 C10.2587 5.84592 4.58333 7.47094 4.58333 9.16667 L4.58333 15.5833" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path key="p21" d="M17.4167 11 L18.3333 11 C19.3459 11 20.1667 11.8208 20.1667 12.8333 L20.1667 14.6667 C20.1667 15.6792 19.3459 16.5 18.3333 16.5 L17.4167 16.5 Z M4.58333 11 L3.66667 11 C2.65414 11 1.83333 11.8208 1.83333 12.8333 L1.83333 14.6667 C1.83333 15.6792 2.65414 16.5 3.66667 16.5 L4.58333 16.5 Z" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const satisfies Record<string, [number, number, ReactElement]>;

export type AccountGlyphName = keyof typeof glyphs;

export function AccountGlyph({ name }: { name: AccountGlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}