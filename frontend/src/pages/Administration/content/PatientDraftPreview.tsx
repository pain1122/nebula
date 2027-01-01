import { lazy, Suspense, useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  articleDirection,
  type ArticleLanguage,
  isArticleLanguage,
} from "../../../modules/checkupino/content/audience";
import { ArticleContents } from "../../../modules/checkupino/content/ArticleContents";
import {
  indexArticleHeadings,
  withoutSapibaContents,
} from "../../../modules/checkupino/content/articleHeadings";
import { runtimeConfig } from "../../../core";
import { loadDocument } from "../../../modules/checkupino/patientArticles/ArticlePdfPanel";
import { pdfUploadSchema } from "../../../modules/checkupino/content/pdfUploads";
import { contentId, localizedText } from "../../../modules/checkupino/content/api";
import { imageUrl, type sourceThumbnail } from "../../../modules/checkupino/content/media";
import type { FlipbookSource } from "../../../modules/checkupino/content/PdfFlipbook";
import { articleRichHtml } from "./articleRichHtml";
import type { DraftFields } from "./ArticleEditor";
import "../../PatientArticles/PatientArticles.css";

const Book = lazy(() => import("../../../modules/checkupino/content/PdfFlipbook"));
function SelectedPdf({
  file,
  language,
}: {
  readonly file: File;
  readonly language: ArticleLanguage;
}) {
  const { t } = useTranslation();
  const [source, setSource] = useState<FlipbookSource | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void file
      .arrayBuffer()
      .then((buffer) => {
        const bytes = new Uint8Array(buffer);
        if (
          bytes.length > 50 * 1024 * 1024 ||
          new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-"
        )
          throw new Error("Invalid PDF");
        if (!cancelled) setSource({ title: file.name, bytes });
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [file]);
  if (failed) return <p role="alert">{t("content.invalidContent")}</p>;
  if (!source) return <output className="d-block">{t("adminManage.loading")}</output>;
  return (
    <Suspense fallback={<output className="d-block">{t("adminManage.loading")}</output>}>
      <Book
        source={source}
        language={language}
        direction={articleDirection(language)}
        byteLimit={50 * 1024 * 1024}
      />
    </Suspense>
  );
}
export interface PrivatePdfPreviewBinding {
  readonly articleId: string;
  readonly versionId: string;
  readonly attachment: ReturnType<typeof pdfUploadSchema.parse>;
}
export function validPrivatePdfBinding(
  value: unknown,
  language: ArticleLanguage,
): value is PrivatePdfPreviewBinding {
  if (!value || typeof value !== "object") return false;
  const binding = value as Partial<PrivatePdfPreviewBinding>;
  const parsed = pdfUploadSchema.safeParse(binding.attachment);
  return (
    contentId.safeParse(binding.articleId).success &&
    contentId.safeParse(binding.versionId).success &&
    parsed.success &&
    parsed.data.language === language
  );
}
export async function fetchPrivatePdf(
  binding: PrivatePdfPreviewBinding,
  language: ArticleLanguage,
  signal: AbortSignal,
): Promise<FlipbookSource> {
  if (!validPrivatePdfBinding(binding, language))
    throw new Error("Invalid private preview binding");
  const { articleId, versionId, attachment } = binding;
  const path =
    "/api/admin/articles/" +
    articleId +
    "/pdf-uploads/" +
    attachment.id +
    "/preview?" +
    new URLSearchParams({ version_id: versionId, language }).toString();
  const bytes = await loadDocument(
    runtimeConfig.backendOrigin + path,
    attachment.size_bytes,
    signal,
  );
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes.slice().buffer));
  if (
    Array.from(digest, (value) => value.toString(16).padStart(2, "0")).join("") !==
    attachment.checksum_sha256
  )
    throw new Error("PDF preview checksum mismatch");
  return { title: attachment.title, bytes };
}
function SavedPrivatePdf({
  binding,
  language,
}: {
  readonly binding: PrivatePdfPreviewBinding;
  readonly language: ArticleLanguage;
}) {
  const { t } = useTranslation();
  const [source, setSource] = useState<FlipbookSource | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetchPrivatePdf(binding, language, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setSource(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [binding, language]);
  if (failed) return <p role="alert">{t("content.invalidContent")}</p>;
  if (!source) return <output className="d-block">{t("adminManage.loading")}</output>;
  return (
    <Suspense fallback={<output className="d-block">{t("adminManage.loading")}</output>}>
      <Book
        source={source}
        language={language}
        direction={articleDirection(language)}
        byteLimit={50 * 1024 * 1024}
      />
    </Suspense>
  );
}
export interface ArticlePreviewPayload {
  readonly fields: DraftFields;
  readonly language: ArticleLanguage;
  readonly author?: string;
  readonly importedCover?: ReturnType<typeof sourceThumbnail>;
  readonly sapibaImported?: boolean;
  readonly pdf?: File;
  readonly privatePdf?: PrivatePdfPreviewBinding;
}
export function isArticlePreviewPayload(value: unknown): value is ArticlePreviewPayload {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ArticlePreviewPayload>;
  const fields = candidate.fields;
  if (
    !isArticleLanguage(candidate.language) ||
    !fields ||
    typeof fields !== "object" ||
    !fields.translations ||
    !Array.isArray(fields.inline) ||
    !Array.isArray(fields.taxonomy) ||
    !Array.isArray(fields.sources) ||
    fields.inline.length > 30 ||
    fields.taxonomy.length > 30 ||
    fields.sources.length > 20
  )
    return false;
  const text = fields.translations[candidate.language];
  if (
    text &&
    (typeof text.title !== "string" ||
      typeof text.summary !== "string" ||
      typeof text.body_html !== "string" ||
      text.body_html.length > 4_000_000)
  )
    return false;
  if (candidate.pdf && (!(candidate.pdf instanceof File) || candidate.pdf.size > 50 * 1024 * 1024))
    return false;
  if (candidate.privatePdf && !validPrivatePdfBinding(candidate.privatePdf, candidate.language))
    return false;
  if (candidate.importedCover) {
    try {
      const cover = new URL(candidate.importedCover.src, window.location.origin);
      if (
        cover.origin !== window.location.origin ||
        !/^\/api\/admin\/articles\/[0-7][0-9a-hjkmnp-tv-z]{25}\/source-thumbnail\/[0-7][0-9a-hjkmnp-tv-z]{25}$/.test(
          cover.pathname,
        )
      )
        return false;
    } catch {
      return false;
    }
  }
  return true;
}
export default function PatientDraftPreview({
  fields,
  language,
  importedCover,
  sapibaImported,
  pdf,
  privatePdf,
}: ArticlePreviewPayload) {
  const { t } = useTranslation();
  const text = fields.translations[language];
  const prefix = "patient-draft-" + useId().replace(/[^\w-]/g, "");
  if (!text) return <p>{t("content.noTranslation")}</p>;
  const template = document.createElement("template");
  let contents: ReturnType<typeof indexArticleHeadings>;
  try {
    template.innerHTML = articleRichHtml(
      sapibaImported && language === "fa" ? withoutSapibaContents(text.body_html) : text.body_html,
      fields.inline
        .filter((reference) => reference.language === language)
        .map((reference) => reference.asset.id),
      true,
    );
    contents = indexArticleHeadings(template, prefix);
  } catch {
    return <p role="alert">{t("content.invalidContent")}</p>;
  }
  const categories = fields.taxonomy.filter((term) => term.kind === "category");
  const tags = fields.taxonomy.filter((term) => term.kind === "tag");
  const label = (term: DraftFields["taxonomy"][number]) =>
    localizedText(term.display_labels ?? term.labels, language);
  const cover = fields.thumbnail
    ? {
        src: imageUrl(fields.thumbnail.asset.id),
        width: fields.thumbnail.asset.width,
        height: fields.thumbnail.asset.height,
        srcSet: undefined,
      }
    : importedCover;
  return (
    <div className="patient-articles" data-patient-article-preview>
      <div className="row justify-content-center">
        <div className="col-xxl-10">
          <article className="card">
            <div className="card-body" lang={language} dir={articleDirection(language)}>
              <header className="text-center mb-4">
                <p className="text-success text-uppercase mb-2">
                  {categories.map(label).join(" · ")}
                </p>
                <h1 className="h4 mb-2">{text.title || t("content.untitled")}</h1>
                {text.summary && <p className="text-muted mb-4">{text.summary}</p>}
                <div className="d-flex align-items-center justify-content-center flex-wrap gap-2">
                  {tags.map((term) => (
                    <span key={term.id} className="badge bg-primary-subtle text-primary">
                      {label(term)}
                    </span>
                  ))}
                </div>
              </header>
              {cover && (
                <div className="d-flex justify-content-center mb-4">
                  <img
                    className="img-fluid rounded"
                    {...cover}
                    alt={fields.thumbnail?.alt[language] ?? ""}
                    referrerPolicy="origin"
                  />
                </div>
              )}
              {fields.sources.length > 0 && (
                <aside className="mb-4">
                  <h6>{t("patientArticles.sources")}</h6>
                  <ul className="list-unstyled">
                    {fields.sources.map((source, index) => (
                      <li key={index} className="mb-2">
                        {source.label}
                      </li>
                    ))}
                  </ul>
                </aside>
              )}
              <ArticleContents headings={contents.headings} language={language} />
              {pdf ? (
                <SelectedPdf file={pdf} language={language} />
              ) : privatePdf ? (
                <SavedPrivatePdf
                  key={privatePdf.versionId + privatePdf.attachment.id}
                  binding={privatePdf}
                  language={language}
                />
              ) : null}
              <div
                className="patient-article-body article-contents-body"
                lang={language}
                dir={articleDirection(language)}
                dangerouslySetInnerHTML={{ __html: contents.html }}
              />
            </div>
          </article>
        </div>
      </div>
    </div>
  );
}
