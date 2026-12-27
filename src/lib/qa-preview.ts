export const qaPreviews = process.env.NEXT_PUBLIC_BB_QA_PREVIEWS === "1";

export function parsePreview(value: string | string[] | null | undefined): boolean {
  return qaPreviews && value === "1";
}
