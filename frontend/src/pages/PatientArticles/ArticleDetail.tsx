import { articleDirection } from "../../modules/checkupino/content/audience";
import { useArticleAudience } from "../../modules/checkupino/patientArticles/audienceView";
import ArticleAudienceSelector from "./ArticleAudienceSelector";
import ArticlePdfPanel from "../../modules/checkupino/patientArticles/ArticlePdfPanel";
import { useEffect, useMemo } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { Container } from "reactstrap";
import { useTranslation } from "react-i18next";
import BreadCrumb from "../../Components/Common/BreadCrumb";
import { ArticleContents } from "../../modules/checkupino/content/ArticleContents";
import {
  patientArticleContents,
  patientArticleArchive,
  usePatientArticleQuery,
  type PatientArticleDetail,
} from "../../modules/checkupino/patientArticles/api";
import { ArticleCover, ArticleStatus, PatientArticleAccess } from "./index";
import ArticleReadingSliders from "./ArticleReadingSliders";
import BookmarkButton from "./BookmarkButton";
import { useShellAuth } from "../../Layouts/ShellAuthContext";
import { adminCapabilitiesFor } from "../../modules/checkupino/auth/capabilities";
import { usePreviewTab } from "../../modules/checkupino/preview/previewTab";
import PatientDraftPreview, {
  isArticlePreviewPayload,
} from "../Administration/content/PatientDraftPreview";

export function ArticleBody({ article }: { readonly article: PatientArticleDetail }) {
  const { t } = useTranslation();
  const { hash, pathname } = useLocation();
  const { headings, html } = useMemo(() => patientArticleContents(article), [article]);
  const direction = articleDirection(article.content_language);
  useEffect(() => {
    if (!hash && document.scrollingElement) document.scrollingElement.scrollTop = 0;
  }, [hash, pathname]);
  useEffect(() => {
    const target = headings.find(({ id }) => `#${id}` === hash);
    if (target) document.getElementById(target.id)?.scrollIntoView?.();
  }, [headings, hash]);
  return (
    <>
      <ArticleContents headings={headings} language={article.content_language} />
      {import.meta.env.VITE_EDITORIAL_PDF_READER === "1" && (
        <ArticlePdfPanel
          key={JSON.stringify([article.id, article.version_id, article.content_language])}
          articleId={article.id}
          versionId={article.version_id}
          language={article.content_language}
        />
      )}
      <div
        className="patient-article-body article-contents-body"
        lang={article.content_language}
        dir={direction}
        onErrorCapture={(event) => {
          if (event.target instanceof HTMLImageElement)
            event.target.replaceWith(document.createTextNode(t("patientArticles.noImage")));
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </>
  );
}

function Detail() {
  const { userProfile } = useShellAuth();
  const patientMode =
    userProfile?.roles.includes("patient") === true &&
    !adminCapabilitiesFor(userProfile).accessAdminPanel;
  const { articleId = "" } = useParams();
  const [parameters] = useSearchParams();
  const { t } = useTranslation();
  const { language, labelQuery, labelLanguage } = useArticleAudience();
  const publicId = /^(?:h[0-7][0-9a-hjkmnp-tv-z]{25}_)?[0-7][0-9a-hjkmnp-tv-z]{25}$/;
  const valid = publicId.test(articleId);
  const category = parameters.get("category_id") ?? "";
  const categoryId = publicId.test(category) ? category : undefined;
  const result = usePatientArticleQuery(
    { id: articleId, language, categoryId, ...labelQuery },
    { skip: !valid, refetchOnMountOrArgChange: true },
  );
  const article = result.currentData;
  useEffect(() => {
    document.title = article?.title ?? t("patientArticles.title");
  }, [article?.title, t]);
  const back = `/my/articles${parameters.size ? `?${parameters}` : ""}`;
  const relatedCategory = article?.related?.category_id;
  const readingContext =
    relatedCategory && relatedCategory !== categoryId
      ? new URLSearchParams({ category_id: relatedCategory })
      : parameters;
  const filter = (kind: "category" | "tag", id: string) => {
    return patientArticleArchive(kind === "category" ? { category_id: id } : { tag_id: id });
  };
  return (
    <div className="page-content patient-articles">
      <Container fluid>
        <BreadCrumb title={t("patientArticles.article")} pageTitle={t("patientArticles.title")} />
        <ArticleAudienceSelector />
        <Link to={back} className="btn btn-light mb-3">
          {t("patientArticles.back")}
        </Link>
        {!valid ? (
          <p role="alert">{t("patientArticles.unavailable")}</p>
        ) : (
          <ArticleStatus
            loading={result.isFetching}
            error={result.isError}
            retry={result.refetch}
          />
        )}
        {valid && !result.isFetching && !result.isError && article && (
          <>
            <div className="row justify-content-center">
              <div className="col-xxl-10">
                <article className="card">
                  <div className="card-body">
                    {patientMode && (
                      <div className="d-flex justify-content-end mb-3">
                        <BookmarkButton articleId={article.id} />
                      </div>
                    )}
                    <header
                      className="text-center mb-4"
                      lang={article.content_language}
                      dir={articleDirection(article.content_language)}
                    >
                      <p
                        lang={labelLanguage}
                        dir={articleDirection(labelLanguage)}
                        className="text-success text-uppercase mb-2"
                      >
                        {article.categories.map((term) => term.label).join(" · ")}
                      </p>
                      <h1 className="h4 mb-2">{article.title}</h1>
                      {article.summary && <p className="text-muted mb-4">{article.summary}</p>}
                      <div
                        lang={labelLanguage}
                        dir={articleDirection(labelLanguage)}
                        className="d-flex align-items-center justify-content-center flex-wrap gap-2"
                      >
                        {article.tags.map((term) => (
                          <Link
                            to={filter("tag", term.id)}
                            key={term.id}
                            className="badge bg-primary-subtle text-primary"
                          >
                            {term.label}
                          </Link>
                        ))}
                      </div>
                      {article.fallback_used && (
                        <p className="small text-muted mt-2">
                          {t("patientArticles.fallback", {
                            language: t(`patientArticles.language.${article.content_language}`),
                          })}
                        </p>
                      )}
                    </header>
                    <div className="d-flex justify-content-center mb-4">
                      <ArticleCover article={article} detail />
                    </div>
                    {article.source_links.length > 0 && (
                      <aside className="mb-4">
                        <h6>{t("patientArticles.sources")}</h6>
                        <ul className="list-unstyled">
                          {article.source_links.map((source) => (
                            <li key={source.url} className="mb-2">
                              <a href={source.url} rel="noopener noreferrer" target="_blank">
                                {source.label}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </aside>
                    )}
                    <ArticleBody article={article} />
                  </div>
                </article>
              </div>
            </div>
            <ArticleReadingSliders
              article={article}
              language={language}
              articlePath={(id) =>
                `/my/articles/${id}${readingContext.size ? `?${readingContext}` : ""}`
              }
            />
          </>
        )}
      </Container>
    </div>
  );
}

function StaffArticlePreview({ nonce }: { readonly nonce: string | null }) {
  const { userProfile } = useShellAuth();
  const { t } = useTranslation();
  const enabled = adminCapabilitiesFor(userProfile).accessAdminPanel;
  const { data, error } = usePreviewTab(
    nonce,
    "article",
    enabled,
    isArticlePreviewPayload,
    userProfile?.public_id,
  );
  return (
    <div className="page-content patient-articles">
      <Container fluid>
        <BreadCrumb title={t("content.patientView")} pageTitle={t("patientArticles.title")} />
        {!enabled || error ? (
          <p role="alert" className="alert alert-warning">
            {t("content.unavailable")}
          </p>
        ) : !data ? (
          <output className="d-block">{t("adminManage.loading")}</output>
        ) : (
          <>
            <p className="text-muted small">{t("content.patientViewPreviewHint")}</p>
            <PatientDraftPreview {...data} />
          </>
        )}
      </Container>
    </div>
  );
}
export default function ArticleDetail() {
  const [parameters] = useSearchParams();
  return (
    <PatientArticleAccess>
      {parameters.has("preview") ? (
        <StaffArticlePreview nonce={parameters.get("preview")} />
      ) : (
        <Detail />
      )}
    </PatientArticleAccess>
  );
}
