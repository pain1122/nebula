import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Select, { defaultTheme } from "react-select";
import { Container } from "reactstrap";
import BreadCrumb from "../../Components/Common/BreadCrumb";
import { useShellAuth } from "../../Layouts/ShellAuthContext";
import {
  libraryQuerySchema,
  patientArticleCover,
  usePatientArticlesQuery,
  usePatientArticleCategoriesQuery,
  type PatientArticle,
} from "../../modules/checkupino/patientArticles/api";
import "./PatientArticles.css";
import BookmarkButton from "./BookmarkButton";
import RecommendationAnswerConfirmation from "./RecommendationAnswerConfirmation";
import { usePersonalSuggestionsQuery } from "../../modules/checkupino/recommendations/api";

export function PatientArticleAccess({ children }: { children: ReactNode }) {
  const { userProfile } = useShellAuth();
  const { t } = useTranslation();
  if (!userProfile?.roles.includes("patient"))
    return (
      <div className="page-content">
        <p role="alert">{t("patientArticles.denied")}</p>
      </div>
    );
  return <div key={String(userProfile.id)}>{children}</div>;
}

export function ArticleCover({
  article,
  detail = false,
  sizes = detail
    ? "(min-width: 1200px) 850px, calc(100vw - 3rem)"
    : "(min-width: 1200px) 20vw, (min-width: 768px) 25vw, 50vw",
}: {
  article: PatientArticle;
  detail?: boolean;
  sizes?: string;
}) {
  const { t } = useTranslation();
  const [failedPath, setFailedPath] = useState<string | null>(null);
  const cover = patientArticleCover(article);
  return cover && failedPath !== cover.src ? (
    <img
      src={cover.src}
      alt={cover.alt}
      width={cover.width}
      height={cover.height}
      srcSet={cover.srcSet}
      sizes={cover.srcSet ? sizes : undefined}
      style={detail ? { maxWidth: cover.width } : undefined}
      className={detail ? "img-thumbnail w-100 h-auto" : "w-100 h-auto"}
      loading="lazy"
      referrerPolicy={article.thumbnail ? undefined : "no-referrer"}
      onError={() => setFailedPath(cover.src)}
    />
  ) : (
    <figure
      className="patient-article-placeholder bg-light text-muted d-flex align-items-center justify-content-center"
      aria-label={t("patientArticles.noImage")}
    >
      <i className="ri-article-line fs-1" aria-hidden="true" />
    </figure>
  );
}

export function ArticleCard({
  article,
  to,
  children,
  actions,
  showTerms = true,
  coverSizes,
}: {
  article: PatientArticle;
  to: string;
  children?: ReactNode;
  actions?: ReactNode;
  showTerms?: boolean;
  coverSizes?: string;
}) {
  const { t } = useTranslation();
  return (
    <article
      className="card overflow-hidden blog-grid-card h-100 mb-0"
      lang={article.content_language}
      dir={article.content_language === "fa" ? "rtl" : "ltr"}
    >
      <Link
        className="d-block position-relative overflow-hidden"
        to={to}
        aria-label={t("patientArticles.openArticle", { title: article.title })}
      >
        <ArticleCover article={article} sizes={coverSizes} />
      </Link>
      <div className="card-body article-card-body d-flex flex-column p-2 p-lg-3">
        {showTerms && (
          <div className="d-flex gap-1 flex-wrap mb-2">
            {article.categories.map((term) => (
              <span key={term.id} className="badge bg-primary-subtle text-primary">
                {term.label}
              </span>
            ))}
          </div>
        )}
        <h5 className="card-title">
          <Link className="text-reset" to={to}>
            {article.title}
          </Link>
        </h5>
        {showTerms && article.tags.length > 0 && (
          <div className="d-flex gap-1 flex-wrap mb-2">
            {article.tags.map((term) => (
              <span key={term.id} className="badge bg-success-subtle text-success">
                {term.label}
              </span>
            ))}
          </div>
        )}
        {article.summary && <p className="text-muted mb-2">{article.summary}</p>}
        {children}
        {article.fallback_used && (
          <p className="small text-muted">
            {t("patientArticles.fallback", {
              language: t(`patientArticles.language.${article.content_language}`),
            })}
          </p>
        )}
        <div className="article-card-actions d-flex align-items-start justify-content-between gap-1 mt-auto pt-2">
          <Link className="btn btn-primary btn-sm d-inline-flex align-items-center gap-1" to={to}>
            {t("patientArticles.read")} <i className="ri-arrow-right-up-line" aria-hidden="true" />
          </Link>
          {actions}
        </div>
      </div>
    </article>
  );
}

export function ArticleSearchField({
  value,
  onChange,
  className = "col-md-4",
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <div className={className}>
      <label className="visually-hidden" htmlFor="article-search">
        {t("patientArticles.search")}
      </label>
      <div className="input-group">
        <input
          id="article-search"
          type="search"
          className="form-control"
          placeholder={t("patientArticles.search")}
          value={value}
          maxLength={120}
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          type="submit"
          className="btn btn-soft-primary"
          aria-label={t("patientArticles.search")}
        >
          <i className="ri-search-line" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function ArticleStatus({
  loading,
  error,
  retry,
}: {
  loading: boolean;
  error: boolean;
  retry: () => unknown;
}) {
  const { t } = useTranslation();
  return loading ? (
    <output className="d-block py-3">{t("patientArticles.loading")}</output>
  ) : error ? (
    <div role="alert" className="alert alert-warning">
      {t("patientArticles.unavailable")}{" "}
      <button type="button" className="btn btn-light btn-sm" onClick={() => void retry()}>
        {t("patientArticles.retry")}
      </button>
    </div>
  ) : null;
}

type CategoryOption = { id: string; label: string };

const categoryPickerTheme = {
  ...defaultTheme,
  colors: {
    ...defaultTheme.colors,
    neutral0: "var(--vz-secondary-bg)",
    neutral20: "var(--vz-border-color)",
    neutral30: "var(--vz-border-color)",
    neutral50: "var(--vz-secondary-color)",
    neutral80: "var(--vz-body-color)",
    primary: "var(--vz-primary)",
    primary25: "var(--vz-tertiary-bg)",
  },
};

function CategoryFilter({
  value,
  onChange,
  language,
}: {
  value?: string;
  onChange: (value: string) => void;
  language: "en" | "fa";
}) {
  const { t } = useTranslation();
  const result = usePatientArticleCategoriesQuery(language);
  const options = result.currentData ?? [];
  const selected = value
    ? (options.find((term) => term.id === value) ?? {
        id: value,
        label: t("patientArticles.selectedFilter"),
      })
    : null;
  return (
    <div className="col-md-5">
      <label className="visually-hidden" htmlFor="article-category">
        {t("patientArticles.category")}
      </label>
      <Select<CategoryOption, false>
        inputId="article-category"
        instanceId="article-category"
        classNamePrefix="article-category"
        isClearable
        isRtl={language === "fa"}
        isLoading={result.isFetching}
        options={options}
        value={selected}
        getOptionValue={(term: CategoryOption) => term.id}
        placeholder={t("patientArticles.allCategories")}
        noOptionsMessage={() => t("patientArticles.noResults")}
        loadingMessage={() => t("patientArticles.loading")}
        onChange={(term: CategoryOption | null) => onChange(term?.id ?? "")}
        theme={categoryPickerTheme}
      />
      {result.isError && (
        <button
          type="button"
          className="btn btn-link btn-sm px-0"
          onClick={() => void result.refetch()}
        >
          {t("patientArticles.retry")}
        </button>
      )}
    </div>
  );
}

function Library() {
  const { t, i18n } = useTranslation();
  const language: "en" | "fa" = i18n.resolvedLanguage === "fa" ? "fa" : "en";
  const [parameters, setParameters] = useSearchParams();
  const parsed = libraryQuerySchema.safeParse(Object.fromEntries(parameters));
  const [search, setSearch] = useState(parameters.get("q") ?? "");
  useEffect(() => {
    document.title = t("patientArticles.title");
  }, [t]);
  const personal = parsed.success && parsed.data.recommended === "1";
  const assigned = parsed.success && parsed.data.assigned === "1";
  const query = parsed.success
    ? { ...parsed.data, recommended: undefined, language }
    : { language };
  const result = usePatientArticlesQuery(query, {
    skip: !parsed.success || personal,
    refetchOnMountOrArgChange: true,
  });
  const suggestions = usePersonalSuggestionsQuery(
    { language },
    { skip: !personal, refetchOnMountOrArgChange: true, refetchOnFocus: true },
  );
  const fetching = personal ? suggestions.isFetching : result.isFetching;
  const failed = personal ? suggestions.isError : result.isError;
  const retry = personal ? suggestions.refetch : result.refetch;
  const set = (name: string, value: string) => {
    const next = new URLSearchParams(parameters);
    next.delete("page");
    if (value) next.set(name, value);
    else next.delete(name);
    setParameters(next);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    set("q", search.trim());
  };
  const data = personal
    ? suggestions.currentData && {
        items: suggestions.currentData.items.map((item) => item.article),
        pagination: {
          current_page: 1,
          last_page: 1,
          per_page: 6,
          total: suggestions.currentData.items.length,
        },
      }
    : result.currentData;
  const hasSearchFilters =
    parameters.has("q") || parameters.has("category_id") || parameters.has("tag_id");
  const filtered = hasSearchFilters || parameters.has("bookmarked") || assigned;
  return (
    <div className="page-content patient-articles">
      <Container fluid>
        <BreadCrumb
          title={t(
            personal
              ? "recommendationRules.forYou"
              : assigned
                ? "articleAssignments.fromDoctors"
                : parameters.has("bookmarked")
                  ? "patientArticles.saved"
                  : "patientArticles.title",
          )}
          pageTitle={t("navigation.content")}
        />
        <div className="card">
          <div className="card-body p-3">
            <nav className="nav nav-pills flex-wrap gap-1" aria-label={t("patientArticles.title")}>
              <Link
                className={`nav-link ${!personal && !assigned && !parameters.has("bookmarked") ? "active" : ""}`}
                to="/my/articles"
              >
                {t("patientArticles.all")}
              </Link>
              <Link
                className={`nav-link ${parameters.has("bookmarked") ? "active" : ""}`}
                to="/my/articles?bookmarked=1"
              >
                {t("patientArticles.saved")}
              </Link>
              <Link className={`nav-link ${assigned ? "active" : ""}`} to="/my/articles?assigned=1">
                {t("articleAssignments.fromDoctors")}
              </Link>
            </nav>
            {!personal && (
              <form onSubmit={submit} className="row g-2 align-items-start mt-1">
                <ArticleSearchField className="col-md" value={search} onChange={setSearch} />
                <CategoryFilter
                  value={parsed.success ? parsed.data.category_id : undefined}
                  language={language}
                  onChange={(value) => set("category_id", value)}
                />
                {(hasSearchFilters || search || !parsed.success) && (
                  <div className="col-auto">
                    <button
                      type="button"
                      className="btn btn-light"
                      onClick={() => {
                        setSearch("");
                        setParameters(
                          assigned
                            ? { assigned: "1" }
                            : parameters.has("bookmarked")
                              ? { bookmarked: "1" }
                              : {},
                        );
                      }}
                    >
                      {t("patientArticles.reset")}
                    </button>
                  </div>
                )}
              </form>
            )}
          </div>
        </div>
        {!parsed.success ? (
          <p role="alert" className="alert alert-warning">
            {t("patientArticles.invalidQuery")}
          </p>
        ) : (
          <>
            <ArticleStatus loading={fetching} error={failed} retry={retry} />
            {personal && !failed && suggestions.currentData?.answer_confirmation_required && (
              <RecommendationAnswerConfirmation onConfirmed={() => void suggestions.refetch()} />
            )}
            {!fetching && !failed && data && (
              <>
                {data.items.length === 0 ? (
                  <p className="alert alert-info">
                    {t(
                      personal
                        ? `recommendationRules.personalStates.${suggestions.currentData?.state}`
                        : parameters.has("bookmarked")
                          ? "patientArticles.savedEmpty"
                          : assigned && !hasSearchFilters
                            ? "articleAssignments.empty"
                            : filtered
                              ? "patientArticles.noResults"
                              : "patientArticles.empty",
                    )}
                  </p>
                ) : (
                  <div className="row row-cols-2 row-cols-md-4 row-cols-xl-5 g-2 g-lg-3 mb-4">
                    {data.items.map((article) => (
                      <div className="col" key={article.id}>
                        <ArticleCard
                          article={article}
                          to={`/my/articles/${article.id}${parameters.size ? `?${parameters}` : ""}`}
                          actions={<BookmarkButton articleId={article.id} />}
                        >
                          {personal &&
                            suggestions.currentData?.items
                              .filter((item) => item.article.id === article.id)
                              .map((item) => (
                                <p
                                  key={item.article.id}
                                  className="small text-muted"
                                  lang={item.explanation_language}
                                  dir={item.explanation_language === "fa" ? "rtl" : "ltr"}
                                >
                                  {item.explanation}
                                </p>
                              ))}
                        </ArticleCard>
                      </div>
                    ))}
                  </div>
                )}
                {data.pagination.last_page > 1 && (
                  <div className="d-flex align-items-center flex-wrap gap-2 mb-4">
                    <span>
                      {t("patientArticles.page", {
                        page: data.pagination.current_page.toLocaleString(language),
                        pages: data.pagination.last_page.toLocaleString(language),
                        total: data.pagination.total.toLocaleString(language),
                      })}
                    </span>
                    <button
                      type="button"
                      className="btn btn-light"
                      disabled={data.pagination.current_page <= 1}
                      onClick={() => {
                        const next = new URLSearchParams(parameters);
                        next.set("page", String(data.pagination.current_page - 1));
                        setParameters(next);
                      }}
                    >
                      {t("patientArticles.previous")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-light"
                      disabled={data.pagination.current_page >= data.pagination.last_page}
                      onClick={() => {
                        const next = new URLSearchParams(parameters);
                        next.set("page", String(data.pagination.current_page + 1));
                        setParameters(next);
                      }}
                    >
                      {t("patientArticles.next")}
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </Container>
    </div>
  );
}

export default function PatientArticles() {
  const [parameters] = useSearchParams();
  return (
    <PatientArticleAccess>
      <Library key={parameters.toString()} />
    </PatientArticleAccess>
  );
}
