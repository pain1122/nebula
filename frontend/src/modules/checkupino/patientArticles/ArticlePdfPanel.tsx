import { useTranslation } from "react-i18next";
import { normalizeProductLocale } from "../preferences/localization";
import { articleDirection, type ArticleLanguage } from "../content/audience";
import { lazy, Suspense, useEffect, useState } from "react";
import { runtimeConfig } from "../../../core";
import { usePatientArticleDocumentsQuery, type PatientArticleDocument } from "./api";
import type { FlipbookSource } from "../content/PdfFlipbook";

const Book = lazy(() => import("../content/PdfFlipbook"));
const LIMIT = 50 * 1024 * 1024;

export function documentUrl(
  doc: PatientArticleDocument,
  articleId: string,
  versionId: string,
  language: ArticleLanguage,
): string {
  const native = "[0-7][0-9a-hjkmnp-tv-z]{25}";
  const reference = `(?:h${native}_)?${native}`;
  const ids = new RegExp(`^${reference}$`);
  const owner = (id: string) => (id.startsWith("h") ? id.slice(0, 28) : "");
  if (
    !ids.test(articleId) ||
    !ids.test(versionId) ||
    !ids.test(doc.id) ||
    owner(articleId) !== owner(versionId) ||
    owner(articleId) !== owner(doc.id)
  )
    throw new Error("Document identity rejected");
  const match = new RegExp(
    `^/api/my/articles/(${reference})/documents/(${reference})\\?version_id=(${reference})&release_id=(${reference})&language=(en|fa|ar)$`,
  ).exec(doc.content_path);
  if (
    !match ||
    match[1] !== articleId ||
    match[2] !== doc.id ||
    match[3] !== versionId ||
    owner(match[4]) !== owner(articleId) ||
    match[5] !== language
  )
    throw new Error("Document path rejected");
  return runtimeConfig.backendOrigin + doc.content_path;
}

export async function loadDocument(
  url: string,
  expectedSize: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  if (!Number.isSafeInteger(expectedSize) || expectedSize < 5 || expectedSize > LIMIT)
    throw new Error("Invalid document size");
  const response = await fetch(url, {
    credentials: "include",
    signal,
    cache: "no-store",
    redirect: "error",
  });
  if (
    !response.ok ||
    (response.headers.get("content-type") ?? "").split(";")[0] !== "application/pdf" ||
    Number(response.headers.get("content-length")) !== expectedSize ||
    !response.body
  )
    throw new Error("Document unavailable");
  const reader = response.body.getReader();
  const result = new Uint8Array(expectedSize);
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > expectedSize) throw new Error("Document overflow");
      result.set(value, offset);
      offset += value.length;
    }
    if (offset !== expectedSize || new TextDecoder().decode(result.subarray(0, 5)) !== "%PDF-")
      throw new Error("Document integrity mismatch");
    return result;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

function OpenDocument({
  doc,
  articleId,
  versionId,
  language,
}: {
  doc: PatientArticleDocument;
  articleId: string;
  versionId: string;
  language: ArticleLanguage;
}) {
  const binding = JSON.stringify([
    doc.content_path,
    doc.title,
    doc.size_bytes,
    articleId,
    versionId,
    language,
  ]);
  const [settled, setSettled] = useState<{
    binding: string;
    source: FlipbookSource | null;
    error: boolean;
  } | null>(null);
  const current = settled?.binding === binding ? settled : null;
  const source = current?.source ?? null;
  const error = current?.error ?? false;
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const bytes = await loadDocument(
          documentUrl(doc, articleId, versionId, language),
          doc.size_bytes,
          controller.signal,
        );
        if (!controller.signal.aborted)
          setSettled({ binding, source: { title: doc.title, bytes }, error: false });
      } catch {
        if (!controller.signal.aborted) setSettled({ binding, source: null, error: true });
      }
    })();
    return () => controller.abort();
  }, [doc, articleId, versionId, language, binding]);
  const { i18n } = useTranslation();
  const panel = normalizeProductLocale(i18n.resolvedLanguage, language);
  const loading =
    panel === "ar"
      ? "جارٍ فتح الكتيب."
      : panel === "fa"
        ? "در حال باز کردن کتابچه…"
        : "Opening booklet…";
  if (error)
    return (
      <p role="alert">
        {panel === "ar"
          ? "هذا الكتيب غير متاح."
          : panel === "fa"
            ? "کتابچه در دسترس نیست."
            : "This booklet is unavailable."}
      </p>
    );
  if (!source) return <output>{loading}</output>;
  return (
    <Suspense fallback={<output>{loading}</output>}>
      <Book
        source={source}
        language={panel}
        direction={articleDirection(language)}
        byteLimit={LIMIT}
      />
    </Suspense>
  );
}

export default function ArticlePdfPanel({
  articleId,
  versionId,
  language,
}: {
  articleId: string;
  versionId: string;
  language: ArticleLanguage;
}) {
  const { i18n } = useTranslation();
  const panel = normalizeProductLocale(i18n.resolvedLanguage, language);
  const query = usePatientArticleDocumentsQuery(
    { id: articleId, versionId, language },
    { refetchOnMountOrArgChange: true },
  );
  const binding = JSON.stringify([articleId, versionId, language]);
  const [selected, setSelected] = useState<{ binding: string; id: string } | null>(null);
  const docs = query.currentData ?? [];
  const doc = (selected?.binding === binding && docs.find((d) => d.id === selected.id)) || docs[0];
  if (query.isError)
    return (
      <p role="alert">
        {panel === "ar"
          ? "الكتيبات غير متاحة."
          : panel === "fa"
            ? "کتابچه‌ها در دسترس نیستند."
            : "Booklets are unavailable."}
      </p>
    );
  if (!docs.length) return null;
  return (
    <section
      className="mt-4 mb-4"
      lang={panel}
      dir={articleDirection(panel)}
      aria-label={
        panel === "ar"
          ? "الكتيبات التعليمية"
          : panel === "fa"
            ? "کتابچه‌های آموزشی"
            : "Educational booklets"
      }
    >
      {docs.length > 1 && (
        <div className="d-flex flex-wrap gap-2 mb-3">
          {docs.map((item) => (
            <button
              key={item.id}
              type="button"
              className="btn btn-soft-primary"
              aria-pressed={doc?.id === item.id}
              onClick={() => setSelected({ binding, id: item.id })}
            >
              <bdi lang={language}>{item.title}</bdi>
            </button>
          ))}
        </div>
      )}
      {doc && (
        <OpenDocument
          key={doc.content_path}
          doc={doc}
          articleId={articleId}
          versionId={versionId}
          language={language}
        />
      )}
    </section>
  );
}
