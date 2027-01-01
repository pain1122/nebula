import { useEffect, useRef, useState } from "react";
import { Alert, Button, Card, CardBody, CardHeader, Container } from "reactstrap";
import { useTranslation } from "react-i18next";
import BreadCrumb from "../../../Components/Common/BreadCrumb";
import PdfFlipbook, { validPdf, type FlipbookSource } from "../../../modules/checkupino/content/PdfFlipbook";

export default function UiFlipbook() {
  const { i18n } = useTranslation();
  const fa = i18n.resolvedLanguage === "fa";
  const operation = useRef(0);
  const [source, setSource] = useState<FlipbookSource | null>(null);
  const [error, setError] = useState("");
  const [direction, setDirection] = useState<"ltr" | "rtl">("rtl");
  const sample = async (signal?: AbortSignal, verified = false) => {
    const id = ++operation.current;
    setError("");
    try {
      const response = await fetch(import.meta.env.BASE_URL + (verified ? "dev-fixtures/verified-article-38186.pdf" : "dev-fixtures/flipbook-sample.pdf"), { signal, credentials:"same-origin" });
      if (!response.ok) throw new Error();
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!validPdf(bytes)) throw new Error();
      if (id !== operation.current || signal?.aborted) return;
      setSource({ bytes, title: verified ? "SMART · source article 38186" : (fa ? "کتاب نمونه چکاپینو" : "Checkupino sample book") });
    } catch { if (!signal?.aborted && id === operation.current) setError(fa ? "فایل نمونه در دسترس نیست." : "The sample PDF is unavailable."); }
  };
  useEffect(() => {
    const controller = new AbortController();
    document.title = "PDF Flipbook | Developer Toolbox";
    void sample(controller.signal);
    return () => controller.abort();
  }, []);
  const selectFile = async (file?: File) => {
    if (!file) return;
    const id = ++operation.current;
    if (file.size > 25 * 1024 * 1024) { setError(fa ? "حداکثر حجم ۲۵ مگابایت است." : "Maximum file size is 25 MB."); return; }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!validPdf(bytes)) throw new Error();
      if (id !== operation.current) return;
      setSource({bytes,title:file.name}); setError("");
    } catch {if (id === operation.current) setError(fa ? "فایل PDF معتبر نیست." : "Choose a valid PDF file.");}
  };
  return <div className="page-content"><Container fluid>
    <BreadCrumb title={fa ? "کتاب ورق‌زن PDF" : "PDF Flipbook"} pageTitle="Advance UI" />
    <Card>
      <CardHeader><h4 className="card-title mb-0">{fa ? "نمایش کتاب ورق‌زن" : "PDF Flipbook"}</h4></CardHeader>
      <CardBody>
        <p className="text-muted">{fa ? "پیش‌نمایش توسعه، بدون بارگذاری یا تغییر مقالات. فایل انتخاب‌شده فقط در مرورگر پردازش می‌شود." : "Developer preview. Local documents are processed in the browser only; nothing is uploaded or linked to an article."}</p>
        <div className="d-flex flex-wrap gap-2 mb-3 align-items-center">
          <Button color="soft-primary" onClick={() => void sample()}>{fa ? "کتاب نمونه" : "Sample book"}</Button>
          {import.meta.env.VITE_DEV_FLIPBOOK_VERIFIED_SAMPLE === "1" && <Button color="soft-success" onClick={() => void sample(undefined, true)}>{fa ? "نمونه مقاله واقعی" : "Verified article sample"}</Button>}
          <label className="btn btn-soft-secondary mb-0">{fa ? "انتخاب فایل PDF" : "Choose local PDF"}<input type="file" accept=".pdf,application/pdf" className="visually-hidden" onChange={e => { void selectFile(e.target.files?.[0]); e.target.value = ""; }}/></label>
          <Button color="light" onClick={() => setDirection(v => v === "rtl" ? "ltr" : "rtl")} aria-label="Toggle reading direction">{direction.toUpperCase()}</Button>
          {source && <span className="text-muted small">{source.title}</span>}
        </div>
        {error && <Alert color="warning">{error}</Alert>}
        {source && <PdfFlipbook source={source} direction={direction} language={fa ? "fa" : "en"} />}
      </CardBody>
    </Card>
  </Container></div>;
}