import { describe, expect, it } from "vitest";
import {
  flipIndex,
  flipPageOrder,
  flipShowCover,
  nearbyPages,
  readerPage,
} from "./stPageBookOrder";
describe("vendor book index translation", () => {
  it("preserves logical PDF order in both directions, even and odd volumes", () => {
    for (const total of [1, 5, 6, 999, 1000]) {
      for (const direction of ["ltr", "rtl"] as const) {
        expect(flipPageOrder(total, direction)[flipIndex(1, total, direction)]).toBe(1);
        for (let page = 1; page <= total; page++) {
          expect(readerPage(flipIndex(page, total, direction), total, direction, false)).toBe(page);
          expect(readerPage(flipIndex(page, total, direction), total, direction, true)).toBe(
            page === 1 ? 1 : page - (page % 2),
          );
        }
      }
    }
    expect(flipShowCover(5, "rtl", true)).toBe(false);
    expect(flipShowCover(6, "rtl", true)).toBe(true);
    expect(flipShowCover(5, "ltr", true)).toBe(true);
  });
  it("bounds the page-image cache, even for long documents", () => {
    expect(nearbyPages(1, 1000)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(nearbyPages(999, 1000)).toEqual([994, 995, 996, 997, 998, 999, 1000]);
    expect(nearbyPages(2, 3)).toEqual([1, 2, 3]);
  });
});
