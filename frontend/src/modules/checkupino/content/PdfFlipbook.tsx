import { useEffect, useId, useRef, useState } from "react";
import { Alert, Spinner } from "reactstrap";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import "./PdfFlipbook.css";
import StPageBook, { type StPageBookHandle } from "./StPageBook";

const LIMIT = 25 * 1024 * 1024;
export const EDITORIAL_PDF_LIMIT = 50 * 1024 * 1024;
const MAX_PAGES = 1000;
const resourceBase = () =>
  new URL(import.meta.env.BASE_URL + "pdfjs-assets/", window.location.origin).href;
export type FlipbookDirection = "ltr" | "rtl";
export type FlipbookSource = { readonly title: string; readonly bytes: Uint8Array };

export const pagesFor = (index: number, total: number, spread: boolean): number[] =>
  index < 1 || index > total
    ? []
    : spread && index > 1 && index + 1 <= total
      ? [index, index + 1]
      : [index];
export const stepPage = (index: number, total: number, spread: boolean, delta: number): number => {
  if (!spread) return Math.max(1, Math.min(total, index + delta));
  if (delta < 0) return index <= 2 ? 1 : Math.max(2, index - 2);
  return Math.min(total, index === 1 ? 2 : index + 2);
};
export const jumpPage = (index: number, total: number, spread: boolean) => {
  const page = Math.max(1, Math.min(total, Math.trunc(index)));
  return spread && page > 1 ? page - (page % 2) : page;
};
export function validPdf(bytes: Uint8Array, byteLimit = LIMIT): boolean {
  return (
    Number.isSafeInteger(byteLimit) &&
    byteLimit > 0 &&
    byteLimit <= EDITORIAL_PDF_LIMIT &&
    bytes.length >= 5 &&
    bytes.length <= byteLimit &&
    bytes[0] === 37 &&
    bytes[1] === 80 &&
    bytes[2] === 68 &&
    bytes[3] === 70 &&
    bytes[4] === 45
  );
}

type ReaderIconName =
  | "sideLeft"
  | "sideRight"
  | "single"
  | "spread"
  | "zoomIn"
  | "zoomOut"
  | "full"
  | "exit"
  | "download"
  | "share"
  | "more";
function ReaderIcon({ name }: { name: ReaderIconName }) {
  const paths: Record<ReaderIconName, string> = {
    sideLeft: "m16 22-10-10 10-10",
    sideRight: "m8 22 10-10-10-10",
    single: "M6 3h12v18H6z",
    spread: "M3 4h8v16H3zM13 4h8v16h-8z",
    zoomIn: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM7 12h10M12 7v10",
    zoomOut: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM7 12h10",
    full: "M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5",
    exit: "M3 8h5V3M21 8h-5V3M16 21v-5h5M8 21v-5H3",
    download: "M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4",
    share:
      "M6 12 18 5M6 12l12 7M6 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM23 5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM23 19a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z",
    more: "M5 12h.1M12 12h.1M19 12h.1",
  };
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "more" ? 3.5 : 1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export default function PdfFlipbook({
  source,
  direction = "ltr",
  language = "en",
  byteLimit = LIMIT,
}: {
  source: FlipbookSource;
  direction?: FlipbookDirection;
  language?: "en" | "fa" | "ar";
  byteLimit?: number;
}) {
  const fa = language === "fa";
  const labels =
    language === "ar"
      ? {
          previous: "السابق",
          next: "التالي",
          page: "الصفحة",
          pages: "من",
          single: "صفحة واحدة",
          spread: "صفحتان متقابلتان",
          zoomOut: "تصغير",
          zoomIn: "تكبير",
          fit: "إعادة ضبط التكبير",
          download: "تنزيل PDF",
          open: "فتح PDF",
          renderFailed: "تعذر عرض الصفحة. جرّب فتح ملف PDF.",
          error: "تعذر فتح ملف PDF. اختر ملفًا صالحًا غير مشفّر.",
          loading: "جارٍ فتح الكتيب",
        }
      : fa
        ? {
            previous: "قبلی",
            next: "بعدی",
            page: "صفحه",
            pages: "از",
            single: "تک‌صفحه",
            spread: "دوصفحه",
            zoomOut: "کوچک‌نمایی",
            zoomIn: "بزرگ‌نمایی",
            fit: "بازنشانی",
            download: "دانلود PDF",
            open: "نمایش PDF",
            renderFailed: "نمایش صفحه ممکن نیست. از فایل PDF استفاده کنید.",
            error: "نمایش PDF ممکن نیست. فایل معتبر و بدون رمز را انتخاب کنید.",
            loading: "در حال آماده‌سازی کتاب",
          }
        : {
            previous: "Previous",
            next: "Next",
            page: "Page",
            pages: "of",
            single: "Single page",
            spread: "Facing pages",
            zoomOut: "Zoom out",
            zoomIn: "Zoom in",
            fit: "Reset zoom",
            download: "Download PDF",
            open: "Open PDF",
            renderFailed: "This page could not render. Try the PDF file instead.",
            error: "Could not open this PDF. Choose a valid, unencrypted PDF.",
            loading: "Opening book",
          };
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [spread, setSpread] = useState(() => window.innerWidth >= 600);
  const [zoom, setZoom] = useState(1);
  const [blobUrl, setBlobUrl] = useState("");
  const bookRef = useRef<StPageBookHandle>(null);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- Reset state when the external PDF loading task is replaced.
    setPdf(null);
    setFailed(false);
    setPage(1);
    setPageInput("1");
    if (!validPdf(source.bytes, byteLimit)) {
      setFailed(true);
      setBlobUrl("");
      return;
    }
    const original = source.bytes.slice();
    const url = URL.createObjectURL(new Blob([original], { type: "application/pdf" }));
    setBlobUrl(url);
    const base = resourceBase();
    GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.js";
    const loading = getDocument({
      data: source.bytes.slice(),
      cMapUrl: base + "cmaps/",
      cMapPacked: true,
      standardFontDataUrl: base + "standard_fonts/",
      wasmUrl: base + "wasm/",
      iccUrl: base + "iccs/",
      enableXfa: false,
      useSystemFonts: false,
      stopAtErrors: true,
      maxImageSize: 24_000_000,
      canvasMaxAreaInBytes: 64_000_000,
    });
    let disposed = false;
    loading.onPassword = () => {
      if (!disposed) setFailed(true);
      void loading.destroy().catch(() => undefined);
    };
    void loading.promise
      .then((doc) => {
        if (disposed) return;
        if (doc.numPages < 1 || doc.numPages > MAX_PAGES) {
          setFailed(true);
          void loading.destroy().catch(() => undefined);
          return;
        }
        setPdf(doc);
      })
      .catch(() => {
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
      URL.revokeObjectURL(url);
      void loading.destroy().catch(() => undefined);
    };
  }, [source, byteLimit]);
  const total = pdf?.numPages ?? 0;
  const setPosition = (next: number) => {
    setPage(next);
    setPageInput(String(next));
  };
  const navigate = (delta: -1 | 1) => {
    if (bookRef.current) {
      bookRef.current.turn(delta);
      return;
    }
    if (pdf) setPosition(jumpPage(stepPage(page, total, spread, delta), total, spread));
  };
  const chooseSpread = (next: boolean) => {
    setSpread(next);
    if (total) setPosition(jumpPage(page, total, next));
  };
  const range = pagesFor(page, total, spread);
  const keyboardTurn = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      navigate((e.key === "ArrowRight") === (direction === "ltr") ? 1 : -1);
    }
  };
  const shellRef = useRef<HTMLElement>(null);
  const [nativeFullscreen, setFullscreen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const fullscreen = nativeFullscreen || expanded;
  useEffect(() => {
    if (!expanded) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [expanded]);
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === shellRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const fullscreenLabel =
    language === "ar"
      ? fullscreen
        ? "خروج من ملء الشاشة"
        : "ملء الشاشة"
      : fa
        ? fullscreen
          ? "خروج از تمام صفحه"
          : "تمام صفحه"
        : fullscreen
          ? "Exit fullscreen"
          : "Fullscreen";
  const toggleFullscreen = () => {
    const shell = shellRef.current;
    if (!shell) return;
    if (expanded) {
      setExpanded(false);
      return;
    }
    if (document.fullscreenElement === shell) {
      void document.exitFullscreen().catch(() => undefined);
      return;
    }
    if (document.fullscreenEnabled && shell.requestFullscreen) {
      void shell.requestFullscreen().catch(() => setExpanded(true));
    } else setExpanded(true);
  };
  const [moreOpen, setMoreOpen] = useState(false);
  const [shareStatus, setShareStatus] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const pageInputId = useId();
  const actionLabels =
    language === "fa"
      ? {
          more: "گزینه‌های بیشتر",
          share: "اشتراک‌گذاری",
          unsupported: "اشتراک‌گذاری در این مرورگر در دسترس نیست. فایل PDF را دانلود کنید.",
        }
      : language === "ar"
        ? {
            more: "المزيد من الخيارات",
            share: "مشاركة",
            unsupported: "المشاركة غير متاحة في هذا المتصفح. نزّل ملف PDF.",
          }
        : {
            more: "More options",
            share: "Share",
            unsupported: "Sharing is unavailable in this browser. Download the PDF to share it.",
          };
  useEffect(() => {
    if (!moreOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target))
        setMoreOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMoreOpen(false);
        moreRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [moreOpen]);
  const sharePdf = async () => {
    // Share only the already-authorized booklet bytes, never a session or patient URL.
    const file = new File([source.bytes.slice()], "document.pdf", { type: "application/pdf" });
    if (typeof navigator.share !== "function" || !navigator.canShare?.({ files: [file] })) {
      setShareStatus(actionLabels.unsupported);
      return;
    }
    try {
      await navigator.share({ files: [file], title: source.title });
      setMoreOpen(false);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        setShareStatus(actionLabels.unsupported);
    }
  };
  const atEnd = range.at(-1) === total;
  return (
    <section
      ref={shellRef}
      className={"flipbook-shell" + (expanded ? " flipbook-is-expanded" : "")}
      dir={direction}
      aria-label={source.title}
    >
      {failed ? (
        <Alert color="warning" className="m-3" role="alert">
          {labels.error}
        </Alert>
      ) : !pdf ? (
        <output className="flipbook-loading">
          <Spinner size="sm" /> {labels.loading}
        </output>
      ) : (
        <>
          <div className="flipbook-view" dir={direction} aria-label={source.title}>
            <div className="flipbook-stage">
              <StPageBook
                ref={bookRef}
                pdf={pdf}
                page={page}
                zoom={zoom}
                spread={spread && total > 1}
                fullscreen={fullscreen}
                direction={direction}
                label={labels.page}
                loadingLabel={labels.loading}
                failureLabel={labels.renderFailed}
                onPosition={setPosition}
              />
            </div>
            <button
              type="button"
              className="flipbook-side"
              data-control="side-prev"
              aria-label={labels.previous}
              title={labels.previous}
              disabled={page <= 1}
              onClick={() => navigate(-1)}
              onKeyDown={keyboardTurn}
            >
              <ReaderIcon name={direction === "rtl" ? "sideRight" : "sideLeft"} />
            </button>
            <button
              type="button"
              className="flipbook-side"
              data-control="side-next"
              aria-label={labels.next}
              title={labels.next}
              disabled={atEnd}
              onClick={() => navigate(1)}
              onKeyDown={keyboardTurn}
            >
              <ReaderIcon name={direction === "rtl" ? "sideLeft" : "sideRight"} />
            </button>
          </div>
          <div className="flipbook-dock-wrap" lang={language} dir="ltr">
            <div className="flipbook-dock">
              <form
                className="flipbook-page-form"
                dir="ltr"
                onSubmit={(e) => {
                  e.preventDefault();
                  const n = Number(pageInput);
                  if (Number.isFinite(n)) setPosition(jumpPage(n, total, spread));
                }}
              >
                <label className="visually-hidden" htmlFor={pageInputId}>
                  {labels.page}
                </label>
                <input
                  id={pageInputId}
                  data-control="page-input"
                  className="flipbook-page-input"
                  inputMode="numeric"
                  type="number"
                  min={1}
                  max={total}
                  value={pageInput}
                  onChange={(e) => setPageInput(e.target.value)}
                  onBlur={() => setPageInput(String(page))}
                />
                <span className="flipbook-page-total" aria-live="polite">
                  /{total}
                </span>
              </form>
              <button
                type="button"
                className="flipbook-icon"
                data-control="zoom-in"
                onClick={() => setZoom((v) => Math.min(2, v + 0.25))}
                disabled={zoom >= 2}
                aria-label={labels.zoomIn}
                title={labels.zoomIn}
              >
                <ReaderIcon name="zoomIn" />
              </button>
              <button
                type="button"
                className="flipbook-icon"
                data-control="zoom-out"
                onClick={() => setZoom((v) => Math.max(0.75, v - 0.25))}
                disabled={zoom <= 0.75}
                aria-label={labels.zoomOut}
                title={labels.zoomOut}
              >
                <ReaderIcon name="zoomOut" />
              </button>
              <button
                type="button"
                className="flipbook-icon"
                data-control="fullscreen"
                onClick={toggleFullscreen}
                aria-label={fullscreenLabel}
                title={fullscreenLabel}
              >
                <ReaderIcon name={fullscreen ? "exit" : "full"} />
              </button>
              <div className="flipbook-menu-wrap" ref={menuRef}>
                <button
                  type="button"
                  className="flipbook-icon"
                  data-control="more"
                  ref={moreRef}
                  aria-label={actionLabels.more}
                  title={actionLabels.more}
                  aria-expanded={moreOpen}
                  aria-controls={menuId}
                  onClick={() => {
                    setShareStatus("");
                    setMoreOpen((v) => !v);
                  }}
                >
                  <ReaderIcon name="more" />
                </button>
                {moreOpen && (
                  <div
                    className="flipbook-menu"
                    id={menuId}
                    dir={language === "en" ? "ltr" : "rtl"}
                  >
                    <button
                      type="button"
                      className="flipbook-menu-action"
                      data-control="view"
                      disabled={total < 2}
                      onClick={() => {
                        chooseSpread(!spread);
                        setMoreOpen(false);
                        moreRef.current?.focus();
                      }}
                    >
                      <ReaderIcon name={spread ? "single" : "spread"} />
                      {spread ? labels.single : labels.spread}
                    </button>
                    {blobUrl && (
                      <a
                        className="flipbook-menu-action"
                        data-control="download"
                        href={blobUrl}
                        download="document.pdf"
                      >
                        <ReaderIcon name="download" />
                        {labels.download}
                      </a>
                    )}
                    <button
                      type="button"
                      className="flipbook-menu-action"
                      data-control="share"
                      onClick={() => void sharePdf()}
                    >
                      <ReaderIcon name="share" />
                      {actionLabels.share}
                    </button>
                    {shareStatus && (
                      <output className="flipbook-share-status">{shareStatus}</output>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
