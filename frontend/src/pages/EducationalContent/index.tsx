import { articleDirection } from "../../modules/checkupino/content/audience";
import { useArticleAudience } from "../../modules/checkupino/patientArticles/audienceView";
import ArticleAudienceSelector from "../PatientArticles/ArticleAudienceSelector";
import { useEffect, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Container } from "reactstrap";
import BreadCrumb from "../../Components/Common/BreadCrumb";
import {
  useEducationArticleQuery,
  useEducationSectionQuery,
} from "../../modules/checkupino/education/api";
import {
  educationArticlePath,
  educationPublicId,
  educationSection,
  educationSectionPath,
  educationSections,
} from "../../modules/checkupino/education/sections";
import { articleSearchSchema } from "../../modules/checkupino/patientArticles/api";
import {
  ArticleCard,
  ArticleCover,
  ArticleSearchField,
  ArticleStatus,
  PatientArticleAccess,
} from "../PatientArticles";
import { ArticleBody } from "../PatientArticles/ArticleDetail";
import ArticleReadingSliders from "../PatientArticles/ArticleReadingSliders";

const categoryImages: Partial<Record<string, string>> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("../../assets/images/education/*.png", {
      eager: true,
      import: "default",
      query: "?url",
    }),
  ).map(([file, url]) => [
    `sapiba-edu-${file.slice(file.lastIndexOf("/") + 1, -".png".length)}`,
    url,
  ]),
);

const additionalArtwork: Partial<Record<string, string>> = {
  surgery: "surgery-human-body",
  "sapiba-edu-wp-category-1": "general",
  "sapiba-edu-cancer-razavi": "cancer",
  "sapiba-edu-rhc": "health-check",
  "sapiba-edu-heart-2": "heart",
  "sapiba-edu-iranmehr-radiology-care": "diagnostics",
  "sapiba-edu-plastic-surgery": "cosmetic-surgery",
  "sapiba-edu-healthday": "healthcare",
  "sapiba-edu-edu": "book",
  "sapiba-edu-health-day": "day",
  "sapiba-edu-stroke": "brain",
  "sapiba-edu-drnayebi": "doctors-office",
  "sapiba-edu-drnayebi1": "gastroenterology",
  "sapiba-edu-drnayebi2": "digestion",
  "sapiba-edu-drnayebi3": "metabolism",
  "sapiba-edu-follow-up-of-sick-child": "child-care",
  "sapiba-edu-pajouh": "doctor-consultation",
  "sapiba-edu-functional-nutrition": "healthy-lifestyle",
  "sapiba-edu-sleep-stress-and-the-mind": "psychology",
  "sapiba-edu-evaluation-before-tirzepatide": "health-check",
  "sapiba-edu-wp-category-167": "hospital",
};

const additionalIcons: Partial<Record<string, string>> = {
  "sapiba-edu-weight-loss": "ri-scales-3-line",
  "sapiba-edu-physical-activity": "ri-run-line",
  "sapiba-edu-weight-loss-drugs": "ri-capsule-line",
  "sapiba-edu-insta": "ri-movie-line",
  "sapiba-edu-guide-doses-of-tirzepatide": "ri-syringe-line",
};

const categoryIcons = [
  [/heart|cardio|vascular|blood/, "ri-heart-pulse-line"],
  [/brain|neuro|psych|mental/, "ri-mental-health-line"],
  [/child|baby|pregnan|women/, "ri-parent-line"],
  [/diet|nutrition|gastro/, "ri-restaurant-line"],
  [/discharge|surgery|oncolog/, "ri-hospital-line"],
  [/training|nurs|emeduc|staff/, "ri-team-line"],
] as const;

function readPage(search: URLSearchParams) {
  const page = Number(search.get("page") ?? "1");
  return Number.isInteger(page) && page >= 1 && page <= 10000 ? page : 1;
}

function CategorySearch({
  initialValue,
  onSearch,
}: {
  initialValue: string;
  onSearch: (q: string) => void;
}) {
  const [value, setValue] = useState(initialValue);
  return (
    <search>
      <form
        className="row g-3 mb-4"
        onSubmit={(event) => {
          event.preventDefault();
          onSearch(value.trim());
        }}
      >
        <ArticleSearchField value={value} onChange={setValue} />
      </form>
    </search>
  );
}

function Section() {
  const { pathname } = useLocation();
  const [search, setSearch] = useSearchParams();
  const { t } = useTranslation();
  const { language, labelQuery } = useArticleAudience();
  const section = educationSection(pathname.split("/").filter(Boolean).at(-1));
  const categoryId = search.get("category_id") ?? undefined;
  const q = categoryId ? (search.get("q") ?? "") : "";
  const searchValid = articleSearchSchema.safeParse(q).success;
  const page = readPage(search);
  const invalid = !section || (categoryId !== undefined && !educationPublicId.test(categoryId));
  const result = useEducationSectionQuery(
    {
      section: section?.key ?? educationSections[0].key,
      categoryId,
      language,
      ...labelQuery,
      page,
      ...(q ? { q } : {}),
    },
    { skip: invalid || !searchValid, refetchOnMountOrArgChange: true },
  );
  const current = result.currentData;
  const sectionTitle = section ? t(`education.sections.${section.key}`) : t("education.title");
  const category = current?.trail.at(-1);
  useEffect(() => {
    document.title = category?.label ?? sectionTitle;
  }, [category?.label, sectionTitle]);
  if (!section || invalid) {
    return (
      <div className="page-content">
        <Container fluid>
          <p role="alert">{t("patientArticles.unavailable")}</p>
        </Container>
      </div>
    );
  }

  const parent = current?.trail.at(-2);

  return (
    <div className="page-content patient-articles">
      <Container fluid>
        <BreadCrumb title={category?.label ?? sectionTitle} pageTitle={t("education.title")} />
        <ArticleAudienceSelector onChange={() => setSearch(new URLSearchParams())} />
        {category && (
          <Link className="btn btn-light mb-3" to={educationSectionPath(section.key, parent?.id)}>
            {t("education.backTo", { name: parent?.label ?? sectionTitle })}
          </Link>
        )}
        {categoryId && (
          <CategorySearch
            key={`${categoryId}:${q}`}
            initialValue={q}
            onSearch={(term) => {
              const next = new URLSearchParams({ category_id: categoryId });
              if (term) next.set("q", term);
              setSearch(next);
            }}
          />
        )}
        {searchValid ? (
          <ArticleStatus
            loading={result.isFetching}
            error={result.isError}
            retry={result.refetch}
          />
        ) : (
          <p role="alert" className="alert alert-warning">
            {t("education.invalidSearch")}
          </p>
        )}
        {searchValid && !result.isFetching && !result.isError && current && (
          <>
            {current.children.length > 0 && (
              <ul className="row g-3 list-unstyled mb-4" aria-label={t("education.subcategories")}>
                {current.children.map((child) => {
                  const additional = section.key === "additional-topics";
                  const artwork = additional ? additionalArtwork[child.slug] : undefined;
                  const image = categoryImages[artwork ? `sapiba-edu-${artwork}` : child.slug];
                  const icon =
                    (additional ? additionalIcons[child.slug] : undefined) ??
                    categoryIcons.find(([pattern]) => pattern.test(child.slug))?.[1] ??
                    section.icon;
                  return (
                    <li className="col-12 col-md-6 col-lg-4 col-xl-3" key={child.id}>
                      <Link
                        className="card h-100 mb-0 text-body text-center"
                        lang={child.language}
                        dir={articleDirection(child.language)}
                        to={educationSectionPath(section.key, child.id)}
                      >
                        <span className="card-body d-flex flex-column align-items-center justify-content-center gap-2">
                          <span
                            className={
                              additional
                                ? "avatar-md d-inline-flex align-items-center justify-content-center bg-primary-subtle rounded-3"
                                : undefined
                            }
                          >
                            {image ? (
                              <img
                                src={image}
                                width={56}
                                height={56}
                                alt=""
                                className="object-fit-contain"
                                loading="lazy"
                              />
                            ) : (
                              <i className={`${icon} fs-2 text-primary`} aria-hidden="true" />
                            )}
                          </span>
                          <span className="fw-medium">{child.label}</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            {current.items.length > 0 && (
              <div className="row row-cols-1 row-cols-md-2 row-cols-lg-3 row-cols-xl-4 g-2 g-lg-3 mb-4">
                {current.items.map((item) => (
                  <div className="col" key={item.id}>
                    <ArticleCard
                      article={item}
                      to={educationArticlePath(item.id, section.key, categoryId, page, q)}
                      showTerms={false}
                    />
                  </div>
                ))}
              </div>
            )}
            {!current.pagination.total && (q || !current.children.length) && (
              <p className="text-muted">{t(q ? "education.noSearchResults" : "education.empty")}</p>
            )}
            {current.pagination.last_page > 1 && (
              <nav className="d-flex gap-2" aria-label={t("education.articles")}>
                {page > 1 && (
                  <Link
                    className="btn btn-light"
                    to={educationSectionPath(section.key, categoryId, page - 1, q)}
                  >
                    {t("education.previous")}
                  </Link>
                )}
                {page < current.pagination.last_page && page < 10000 && (
                  <Link
                    className="btn btn-light"
                    to={educationSectionPath(section.key, categoryId, page + 1, q)}
                  >
                    {t("education.next")}
                  </Link>
                )}
              </nav>
            )}
          </>
        )}
      </Container>
    </div>
  );
}

function Article() {
  const { articleId = "" } = useParams();
  const [search] = useSearchParams();
  const { t } = useTranslation();
  const { language, labelQuery } = useArticleAudience();
  const sectionContext = educationSection(search.get("section"));
  const section = sectionContext ?? educationSections[0];
  const category = search.get("category_id") ?? "";
  const categoryId = educationPublicId.test(category) ? category : undefined;
  const q = articleSearchSchema.safeParse(search.get("q") ?? "");
  const valid = educationPublicId.test(articleId);
  const result = useEducationArticleQuery(
    { articleId, language, categoryId, ...labelQuery },
    { skip: !valid, refetchOnMountOrArgChange: true },
  );
  const article = result.currentData;
  useEffect(() => {
    document.title = article?.title ?? t("education.title");
  }, [article?.title, t]);
  const hasCategoryContext = !!categoryId && categoryId === article?.related?.category_id;

  return (
    <div className="page-content patient-articles">
      <Container fluid>
        <BreadCrumb
          title={t(`education.sections.${section.key}`)}
          pageTitle={t("education.title")}
        />
        <ArticleAudienceSelector />
        <Link
          className="btn btn-light mb-3"
          to={educationSectionPath(
            section.key,
            categoryId,
            readPage(search),
            q.success ? q.data : undefined,
          )}
        >
          {t("education.backTo", { name: t(`education.sections.${section.key}`) })}
        </Link>
        {!valid && <p role="alert">{t("patientArticles.unavailable")}</p>}
        <ArticleStatus loading={result.isFetching} error={result.isError} retry={result.refetch} />
        {valid && !result.isFetching && !result.isError && article && (
          <>
            <article className="card">
              <div className="card-body">
                <header
                  lang={article.content_language}
                  dir={articleDirection(article.content_language)}
                >
                  <h1 className="h4 mb-3">{article.title}</h1>
                  {article.summary && <p className="text-muted">{article.summary}</p>}
                </header>
                {article.thumbnail && <ArticleCover article={article} detail />}
                <div className="row mt-4">
                  <div className="col-lg-9">
                    <ArticleBody article={article} />
                  </div>
                </div>
              </div>
            </article>
            <ArticleReadingSliders
              article={article}
              language={language}
              articlePath={(id) =>
                sectionContext
                  ? educationArticlePath(
                      id,
                      sectionContext.key,
                      hasCategoryContext ? categoryId : undefined,
                      hasCategoryContext || !categoryId ? readPage(search) : 1,
                      hasCategoryContext && q.success ? q.data : undefined,
                    )
                  : `/my/education/articles/${id}`
              }
            />
          </>
        )}
      </Container>
    </div>
  );
}

export default function EducationalContent() {
  return (
    <PatientArticleAccess>
      <Section />
    </PatientArticleAccess>
  );
}

export function EducationalArticle() {
  return (
    <PatientArticleAccess>
      <Article />
    </PatientArticleAccess>
  );
}
