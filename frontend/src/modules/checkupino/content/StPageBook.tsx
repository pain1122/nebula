import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { AnnotationMode } from "pdfjs-dist";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { PageFlip } from "../../../vendor/stpageflip/page-flip.module.js";
import {
  flipIndex,
  flipPageOrder,
  flipShowCover,
  nearbyPages,
  readerPage,
} from "./stPageBookOrder";
import "./StPageBook.css";

export interface StPageBookHandle {
  turn: (delta: -1 | 1) => void;
}
interface Props {
  pdf: PDFDocumentProxy;
  page: number;
  zoom: number;
  direction: "ltr" | "rtl";
  spread: boolean;
  fullscreen: boolean;
  label: string;
  loadingLabel: string;
  failureLabel: string;
  onPosition: (page: number) => void;
}

type Leaf = { url: string } | { error: true };
function usePageImages(pdf: PDFDocumentProxy, page: number, zoom: number) {
  const cache = useRef(new Map<number, Leaf>());
  const [images, setImages] = useState<Record<number, Leaf>>({});
  useEffect(() => {
    const owned = new Map<number, Leaf>();
    cache.current = owned;
    // oxlint-disable-next-line react/set-state-in-effect -- Revoke stale image bindings when the PDF or zoom changes.
    setImages({});
    return () => {
      for (const value of owned.values()) if ("url" in value) URL.revokeObjectURL(value.url);
      owned.clear();
    };
  }, [pdf, zoom]);
  useEffect(() => {
    let closed = false;
    let task: RenderTask | undefined;
    const owned = cache.current;
    const required = nearbyPages(page, pdf.numPages);
    // Render current faces first, then adjacent faces. Never rasterize the full document.
    required.sort((a, b) => Math.abs(a - page) - Math.abs(b - page));
    for (const [n, value] of owned) {
      if (required.includes(n)) continue;
      if ("url" in value) URL.revokeObjectURL(value.url);
      owned.delete(n);
    }
    // oxlint-disable-next-line react/set-state-in-effect -- Publish the externally managed bounded image cache.
    setImages(Object.fromEntries(owned));
    void (async () => {
      for (const n of required) {
        if (closed) return;
        if (owned.has(n)) continue;
        let canvas: HTMLCanvasElement | undefined;
        try {
          const handle = await pdf.getPage(n);
          if (closed) return;
          const base = handle.getViewport({ scale: 1 });
          const viewport = handle.getViewport({
            scale: Math.min((1600 * Math.min(zoom, 1.5)) / Math.max(base.width, base.height), 3),
          });
          canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          task = handle.render({ canvas, viewport, annotationMode: AnnotationMode.DISABLE });
          await task.promise;
          task = undefined;
          if (closed) return;
          const blob = await new Promise<Blob | null>((resolve) =>
            canvas!.toBlob(resolve, "image/png"),
          );
          if (closed) return;
          if (!blob) throw new Error("Page image unavailable");
          owned.set(n, { url: URL.createObjectURL(blob) });
        } catch {
          if (closed) return;
          owned.set(n, { error: true });
        } finally {
          if (canvas) {
            canvas.width = 0;
            canvas.height = 0;
          }
        }
        if (!closed) setImages(Object.fromEntries(owned));
      }
    })();
    return () => {
      closed = true;
      task?.cancel();
    };
  }, [pdf, page, zoom]);
  return images;
}

const StPageBook = forwardRef<StPageBookHandle, Props>(function StPageBook(
  { pdf, page, zoom, direction, spread, fullscreen, label, loadingLabel, failureLabel, onPosition },
  ref,
) {
  const outer = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const book = useRef<PageFlip | null>(null);
  const current = useRef(page);

  const position = useRef(onPosition);
  useLayoutEffect(() => {
    current.current = page;
    position.current = onPosition;
  }, [page, onPosition]);
  const [available, setAvailable] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(() => window.innerHeight);
  const [ratio, setRatio] = useState(0);
  const [failed, setFailed] = useState(false);
  const [turning, setTurning] = useState(false);
  const images = usePageImages(pdf, page, zoom);
  const total = pdf.numPages;
  const width = Math.max(
    100,
    Math.floor(
      Math.min(
        // Fit the actual article column, not a fixed page-width cap.
        Math.max(100, available - 2) / (spread ? 2 : 1),
        Math.max(220, viewportHeight - (fullscreen ? 105 : 175)) / (ratio || 1.414),
      ) * zoom,
    ),
  );
  const height = Math.max(1, Math.round(width * ratio));
  const ready = available > 0 && ratio > 0;
  useEffect(() => {
    const node = outer.current;
    if (!node) return;
    const resize = () => {
      setAvailable(node.clientWidth);
      setViewportHeight(window.innerHeight);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    window.addEventListener("resize", resize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, []);
  useEffect(() => {
    let closed = false;
    // oxlint-disable-next-line react/set-state-in-effect -- Clear the external document aspect ratio during replacement.
    setRatio(0);
    void pdf
      .getPage(1)
      .then((p) => {
        const v = p.getViewport({ scale: 1 });
        if (!closed) setRatio(Math.max(0.5, Math.min(2.5, v.height / v.width)));
      })
      .catch(() => {
        if (!closed) setRatio(1.414);
      });
    return () => {
      closed = true;
    };
  }, [pdf]);
  useEffect(() => {
    if (!host.current || !ready) return;
    // oxlint-disable-next-line react/set-state-in-effect -- Reset the external vendor instance status before creating its DOM.
    setFailed(false);
    // oxlint-disable-next-line react/set-state-in-effect -- A recreated book has no in-progress turn.
    setTurning(false);
    const node = document.createElement("div");
    node.className = "stpageflip-book";
    node.style.width = width * (spread ? 2 : 1) + "px";
    node.style.height = height + "px";
    host.current.appendChild(node);
    const leaves = flipPageOrder(total, direction).map((number) => {
      const leaf = document.createElement("div");
      leaf.className = "stpageflip-page physical-book-paper";
      leaf.dataset.pdfPage = String(number);
      const img = document.createElement("img");
      img.alt = label + " " + number;
      img.hidden = true;
      img.draggable = false;
      const placeholder = document.createElement("span");
      placeholder.className = "stpageflip-placeholder";
      placeholder.textContent = loadingLabel;
      leaf.append(img, placeholder);
      return leaf;
    });
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const instance = new PageFlip(node, {
      width,
      height,
      size: "fixed",
      showCover: flipShowCover(total, direction, spread),
      usePortrait: !spread,
      autoSize: false,
      drawShadow: !reduce,
      maxShadowOpacity: 0.5,
      flippingTime: reduce ? 1 : 1000,
      startPage: flipIndex(current.current, total, direction),
      mobileScrollSupport: false,
      showPageCorners: false,
      disableFlipByClick: false,
      clickEventForward: false,
    });
    let closed = false;
    instance.on("flip", ({ data }) => {
      if (closed || typeof data !== "number") return;
      const next = readerPage(data, total, direction, spread);
      if (next !== current.current) {
        current.current = next;
        position.current(next);
      }
    });
    instance.on("changeState", ({ data }) => {
      if (!closed) setTurning(data === "flipping" || data === "user_fold");
    });
    try {
      instance.loadFromHTML(leaves);
      book.current = instance;
    } catch {
      // oxlint-disable-next-line react/set-state-in-effect -- Report a synchronous vendor initialization failure.
      setFailed(true);
      instance.destroy();
    }
    return () => {
      closed = true;
      if (book.current === instance) {
        book.current = null;
        instance.destroy();
      }
      node.remove();
    };
  }, [pdf, total, spread, direction, width, height, ready, label, loadingLabel]);
  useEffect(() => {
    const instance = book.current;
    if (!instance) return;
    const actual = readerPage(instance.getCurrentPageIndex(), total, direction, spread);
    if (actual !== page) instance.turnToPage(flipIndex(page, total, direction));
  }, [page, direction, total, spread]);
  useEffect(() => {
    if (!host.current) return;
    for (const leaf of host.current.querySelectorAll<HTMLElement>("[data-pdf-page]")) {
      const value = images[Number(leaf.dataset.pdfPage)];
      const image = leaf.querySelector("img");
      const placeholder = leaf.querySelector<HTMLElement>(".stpageflip-placeholder");
      if (!image || !placeholder) continue;
      const url = value && "url" in value ? value.url : null;
      if (url) {
        if (image.getAttribute("src") !== url) image.src = url;
        image.hidden = false;
        placeholder.hidden = true;
      } else {
        image.removeAttribute("src");
        image.hidden = true;
        placeholder.hidden = false;
        placeholder.textContent = value && "error" in value ? failureLabel : loadingLabel;
      }
      leaf.setAttribute("aria-busy", String(!value));
    }
  }, [images, pdf, width, height, direction, spread, ready, label, loadingLabel, failureLabel]);
  useImperativeHandle(
    ref,
    () => ({
      turn(delta) {
        const instance = book.current;
        if (!instance || ["flipping", "user_fold"].includes(instance.getState())) return;
        if (delta > 0 === (direction === "ltr")) instance.flipNext("bottom");
        else instance.flipPrev("bottom");
      },
    }),
    [direction],
  );
  return (
    <div ref={outer} className="stpageflip-viewport" dir="ltr">
      {failed && <p role="alert">{failureLabel}</p>}
      <div
        ref={host}
        className="stpageflip-stage physical-book"
        data-book-page={page}
        data-cover-shift={
          spread && (page === 1 || (page === total && total % 2 === 0))
            ? (page === 1) === (direction === "ltr")
              ? "left"
              : "right"
            : "none"
        }
        data-turning={String(turning)}
        aria-label={label}
      />
    </div>
  );
});
export default StPageBook;
