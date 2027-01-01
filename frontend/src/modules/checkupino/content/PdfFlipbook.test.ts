import { describe, expect, it, vi } from "vitest";
vi.mock("pdfjs-dist", () => ({ GlobalWorkerOptions: {}, AnnotationMode: { DISABLE:0 }, getDocument: vi.fn() }));
import { jumpPage, pagesFor, stepPage, validPdf } from "./PdfFlipbook";
describe("flipbook navigation and fixture checks", () => {
 it("keeps cover single and facing pages in original PDF order", () => {
   expect(pagesFor(1, 6, true)).toEqual([1]); expect(pagesFor(2, 6, true)).toEqual([2,3]);
   expect(pagesFor(4, 6, true)).toEqual([4,5]);expect(pagesFor(6,6,true)).toEqual([6]);
 });
 it("clamps navigation and normalizes odd spread jumps", () => {
   expect(stepPage(1,6,true,1)).toBe(2); expect(stepPage(2,6,true,-1)).toBe(1);
   expect(jumpPage(5,6,true)).toBe(4); expect(jumpPage(8,6,true)).toBe(6);
   expect(stepPage(6,6,false,1)).toBe(6); expect(stepPage(1,6,false,-1)).toBe(1);
 });
 it("rejects non-PDF bytes and oversized documents", () => {
   expect(validPdf(new TextEncoder().encode("%PDF-1.4"))).toBe(true);
   expect(validPdf(new TextEncoder().encode("<html>"))).toBe(false);
   expect(validPdf(new Uint8Array(26 * 1024 * 1024))).toBe(false);
   const large = new Uint8Array(50 * 1024 * 1024);
   large.set(new TextEncoder().encode("%PDF-"));
   expect(validPdf(large)).toBe(false);
   expect(validPdf(large,50 * 1024 * 1024)).toBe(true);
   expect(validPdf(large,50 * 1024 * 1024 + 1)).toBe(false);
 });
});