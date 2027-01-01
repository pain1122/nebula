export class PageFlip {
  constructor(root: HTMLElement, settings: Record<string, number | string | boolean>);
  loadFromHTML(items: HTMLElement[]): void;
  turnToPage(page: number): void;
  flipNext(corner?: "top" | "bottom"): void;
  flipPrev(corner?: "top" | "bottom"): void;
  getCurrentPageIndex(): number;
  getState(): string;
  on(event: "flip" | "changeState" | "init", callback: (event: { data: unknown }) => void): void;
  update(): void;
  destroy(): void;
}
