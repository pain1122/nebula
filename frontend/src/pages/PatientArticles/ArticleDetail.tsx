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

export function ArticleBody({ article }: { readonly article: PatientArticleDetail }) {
  const { t } = useTranslation();
  const { hash, pathname } = useLocation();
  const { headings, html } = useMemo(() => patientArticleContents(article), [article]);
  const direction = article.content_language === "fa" ? "rtl" : "ltr";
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
  const { articleId = "" } = useParams();
  const [parameters] = useSearchParams();
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage === "fa" ? "fa" : "en";
  const publicId = /^[0-7][0-9a-hjkmnp-tv-z]{25}$/;
  const valid = publicId.test(articleId);
  const category = parameters.get("category_id") ?? "";
  const categoryId = publicId.test(category) ? category : undefined;
  const result = usePatientArticleQuery(
    { id: articleId, language, categoryId },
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
                    <div className="d-flex justify-content-end mb-3">
                      <BookmarkButton articleId={article.id} />
                    </div>
                    <header
                      className="text-center mb-4"
                      lang={article.content_language}
                      dir={article.content_language === "fa" ? "rtl" : "ltr"}
                    >
                      <p className="text-success text-uppercase mb-2">
                        {article.categories.map((term) => term.label).join(" · ")}
                      </p>
                      <h4 className="mb-2">{article.title}</h4>
                      {article.summary && <p className="text-muted mb-4">{article.summary}</p>}
                      <div className="d-flex align-items-center justify-content-center flex-wrap gap-2">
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
                    <aside className="mb-4">
                      <h6 className="pb-1">{t("patientArticles.author")}</h6>
                      <div className="d-flex gap-2 mb-3">
                        <div
                          className="avatar-sm rounded bg-primary-subtle text-primary d-flex align-items-center justify-content-center flex-shrink-0"
                          aria-hidden="true"
                        >
                          {Array.from(article.author.display_name.trim())[0] ?? ""}
                        </div>
                        <div className="flex-grow-1">
                          <h5 className="mb-1">
                            <bdi>{article.author.display_name}</bdi>
                          </h5>
                        </div>
                      </div>
                      {article.categories.length > 0 && (
                        <section className="mt-4">
                          <h6>{t("patientArticles.category")}</h6>
                          <ul className="list-unstyled">
                            {article.categories.map((term) => (
                              <li key={term.id}>
                                <Link to={filter("category", term.id)}>{term.label}</Link>
                              </li>
                            ))}
                          </ul>
                        </section>
                      )}
                      {article.tags.length > 0 && (
                        <section className="mt-4">
                          <h6>{t("patientArticles.tag")}</h6>
                          <div className="d-flex gap-1 flex-wrap">
                            {article.tags.map((term) => (
                              <Link
                                to={filter("tag", term.id)}
                                key={term.id}
                                className="badge bg-success-subtle text-success"
                              >
                                {term.label}
                              </Link>
                            ))}
                          </div>
                        </section>
                      )}
                      {article.source_links.length > 0 && (
                        <section className="mt-4">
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
                        </section>
                      )}
                    </aside>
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

export default function ArticleDetail() {
  return (
    <PatientArticleAccess>
      <Detail />
    </PatientArticleAccess>
  );
}
