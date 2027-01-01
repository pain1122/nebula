export type ReadingDirection = "ltr" | "rtl";
export const flipIndex = (page: number, total: number, direction: ReadingDirection) =>
  direction === "rtl" ? total - page : page - 1;
export const readerPage = (
  index: number,
  total: number,
  direction: ReadingDirection,
  spread: boolean,
) => {
  const raw = direction === "rtl" ? total - index : index + 1;
  const page = Math.max(1, Math.min(total, raw));
  return spread && page > 1 ? page - (page % 2) : page;
};
export const flipPageOrder = (total: number, direction: ReadingDirection) =>
  Array.from({ length: total }, (_, i) => (direction === "rtl" ? total - i : i + 1));
export const flipShowCover = (total: number, direction: ReadingDirection, spread: boolean) =>
  spread && (direction === "ltr" || total % 2 === 0);
export function nearbyPages(page: number, total: number): number[] {
  // Keep visible and next/previous faces, including the page being turned.
  return [...Array(Math.min(7, total)).keys()].map(
    (i) => Math.max(1, Math.min(total - Math.min(7, total) + 1, page - 3)) + i,
  );
}
