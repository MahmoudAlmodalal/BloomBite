// Vector paths and paints from the copied Figma source frames.
import type { ReactElement } from "react";

const glyphs = {
  pin: [42, 42, <>
    <path d="M21 38.5 C21 38.5 33.25 27.65 33.25 17.5 C33.25 14.2511 31.95938 11.13526 29.66206 8.83794 C27.36474 6.54062 24.2489 5.25 21 5.25 C17.7511 5.25 14.63526 6.54062 12.33794 8.83794 C10.04062 11.13526 8.75 14.2511 8.75 17.5 C8.75 27.65 21 38.5 21 38.5 Z" fill="none" stroke="#ec0800" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M25.375 17.5 C25.375 19.91625 23.41625 21.875 21 21.875 C18.58375 21.875 16.625 19.91625 16.625 17.5 C16.625 15.08375 18.58375 13.125 21 13.125 C23.41625 13.125 25.375 15.08375 25.375 17.5 Z" fill="none" stroke="#ec0800" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </>],
  map: [42, 42, <>
    <path d="M15.75 7 L5.25 10.5 L5.25 35 L15.75 31.5 L26.25 35 L36.75 31.5 L36.75 7 L26.25 10.5 Z" fill="none" stroke="#ec0800" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M15.75 7 L15.75 31.5 M26.25 10.5 L26.25 35" fill="none" stroke="#ec0800" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </>],
} as const satisfies Record<string, [number, number, ReactElement]>;

export type GlyphName = keyof typeof glyphs;

export function Glyph({ name }: { name: GlyphName }) {
  const [width, height, paths] = glyphs[name];
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">{paths}</svg>;
}
