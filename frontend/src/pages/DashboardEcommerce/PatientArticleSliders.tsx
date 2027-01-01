import { articleDirection, type ArticleLanguage } from "../../modules/checkupino/content/audience";
import { useArticleAudience } from "../../modules/checkupino/patientArticles/audienceView";
import { useState, type ReactNode } from "react";
import { useSiteAppearance } from "../../modules/checkupino/settings/SiteAppearance";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Card, CardBody, CardHeader } from "reactstrap";
import { SwiperSlide } from "swiper/react";
import { Navigation, A11y, Keyboard } from "swiper/modules";
import Swiper from "../../Components/Common/DirectionalSwiper";
import {
  usePatientArticlesQuery,
  usePatientArticleCategoriesQuery,
  type PatientArticle,
  type ArticleSource,
  patientArticleArchive,
} from "../../modules/checkupino/patientArticles/api";
import ArticleAudienceSelector from "../PatientArticles/ArticleAudienceSelector";
import type { useLatestAssessmentAdvice } from "../../modules/checkupino/questionnaire/intake";
import { usePersonalSuggestionsQuery } from "../../modules/checkupino/recommendations/api";
import { ArticleCover } from "../PatientArticles";
import BookmarkButton from "../PatientArticles/BookmarkButton";
import RecommendationAnswerConfirmation from "../PatientArticles/RecommendationAnswerConfirmation";
import "swiper/css";
import "swiper/css/navigation";

type Language = ArticleLanguage;

// Retained FeaturedNFT/marketplace card composition, fed only by published patient readers.
export function ArticleSlider({
  title,
  archive,
  items,
  loading,
  error,
  retry,
  empty,
  explanations,
  children,
  footer,
}: {
  readonly title: string;
  readonly archive?: string;
  readonly items: readonly PatientArticle[];
  readonly loading: boolean;
  readonly error: boolean;
  readonly retry: () => unknown;
  readonly empty?: string;
  readonly explanations?: Readonly<Record<string, { text: string; language: Language }>>;
  readonly children?: ReactNode;
  readonly footer?: ReactNode;
}) {
  const { t } = useTranslation();
  const archiveQuery = archive?.startsWith("/my/articles?")
    ? archive.slice("/my/articles".length)
    : "";
  return (
    <Card>
      <CardHeader className="d-flex align-items-center gap-2 flex-wrap">
        <h2 className="card-title h5 mb-0 flex-grow-1">{title}</h2>
        {archive && (
          <Link className="btn btn-soft-primary btn-sm" to={archive}>
            {t("dashboard.viewAll")}
          </Link>
        )}
      </CardHeader>
      <CardBody>
        {children}
        {loading ? (
          <output>{t("adminReservations.loading")}</output>
        ) : error ? (
          <p className="text-muted mb-0">
            {t("patientArticles.unavailable")}{" "}
            <button className="btn btn-link btn-sm" onClick={() => void retry()}>
              {t("adminReservations.refresh")}
            </button>
          </p>
        ) : items.length === 0 ? (
          !children && <p className="text-muted mb-0">{empty ?? t("patientArticles.empty")}</p>
        ) : (
          <Swiper
            modules={[Navigation, A11y, Keyboard]}
            navigation
            a11y={{
              prevSlideMessage: t("patientArticles.previous"),
              nextSlideMessage: t("patientArticles.next"),
            }}
            keyboard={{ enabled: true, onlyInViewport: true }}
            slidesPerView={1}
            spaceBetween={16}
            breakpoints={{ 576: { slidesPerView: 2 }, 1400: { slidesPerView: 3 } }}
            watchOverflow
            className="patient-article-swiper gallery-light"
            aria-label={title}
          >
            {items.map((article) => (
              <SwiperSlide key={article.id} className="h-auto">
                <article className="card explore-box card-animate border h-100 mb-0">
                  <Link to={`/my/articles/${article.id}${archiveQuery}`} aria-label={article.title}>
                    <ArticleCover
                      article={article}
                      sizes="(min-width: 1400px) 33vw, (min-width: 576px) 50vw, 100vw"
                    />
                  </Link>
                  <CardBody>
                    <h3 className="h5">
                      <Link
                        className="text-body"
                        lang={article.content_language}
                        dir={articleDirection(article.content_language)}
                        to={`/my/articles/${article.id}${archiveQuery}`}
                      >
                        {article.title}
                      </Link>
                    </h3>
                    {article.summary && (
                      <p
                        className="text-muted small"
                        lang={article.content_language}
                        dir={articleDirection(article.content_language)}
                      >
                        {article.summary}
                      </p>
                    )}
                    {article.fallback_used && (
                      <p className="text-muted small">
                        {t("patientArticles.fallback", {
                          language: t(`patientArticles.language.${article.content_language}`),
                        })}
                      </p>
                    )}
                    {explanations?.[article.id] && (
                      <p
                        className="text-muted small"
                        lang={explanations[article.id].language}
                        dir={explanations[article.id].language === "fa" ? "rtl" : "ltr"}
                      >
                        {explanations[article.id].text}
                      </p>
                    )}
                    <BookmarkButton articleId={article.id} />
                  </CardBody>
                </article>
              </SwiperSlide>
            ))}
          </Swiper>
        )}
        {footer}
      </CardBody>
    </Card>
  );
}

function SavedArticles({ language }: { readonly language: Language }) {
  const { t } = useTranslation();
  const { labelQuery } = useArticleAudience();
  const query = usePatientArticlesQuery(
    { language, ...labelQuery, bookmarked: "1", per_page: 6 },
    { refetchOnMountOrArgChange: true },
  );
  return (
    <ArticleSlider
      title={t("patientArticles.saved")}
      archive={patientArticleArchive({ bookmarked: "1" })}
      items={query.currentData?.items ?? []}
      loading={query.isFetching}
      error={query.isError}
      retry={query.refetch}
      empty={t("patientArticles.savedEmpty")}
    />
  );
}

type AssessmentAdviceRead = ReturnType<typeof useLatestAssessmentAdvice>;

function PersonalReading({
  language,
  advice,
}: {
  readonly language: Language;
  readonly advice: AssessmentAdviceRead;
}) {
  const { t } = useTranslation();
  const { enabled, labelQuery } = useArticleAudience();
  const assessment = advice.data?.assessment;
  // Cached assessment advice was rendered in its original locale. Fresh audience-aware matching owns the current view.
  const useHealthProfile = enabled || assessment === null;
  const query = usePersonalSuggestionsQuery(
    { language, ...labelQuery, includeCategories: true },
    { skip: !useHealthProfile, refetchOnMountOrArgChange: true, refetchOnFocus: true },
  );
  const data = useHealthProfile ? query.currentData : assessment?.suggestions;
  const error = advice.error || (useHealthProfile && query.isError);
  const items = data?.items ?? [];
  const showPersonal =
    error || (data?.state !== "unavailable" && (!assessment || items.length > 0));
  if (!showPersonal) return null;

  const needsReview = useHealthProfile && !error && data?.answer_confirmation_required;
  const needsAnswers =
    useHealthProfile && !error && !needsReview && data?.state === "insufficient_information";
  return (
    <>
      {showPersonal && (
        <ArticleSlider
          title={t("recommendationRules.forYou")}
          archive={
            useHealthProfile && items.length
              ? patientArticleArchive({ recommended: "1" })
              : undefined
          }
          items={items.map((item) => item.article)}
          explanations={Object.fromEntries(
            items.map((item) => [
              item.article.id,
              { text: item.explanation, language: item.explanation_language },
            ]),
          )}
          loading={!error && (!advice.data || (useHealthProfile && query.isFetching && !data))}
          error={error}
          retry={useHealthProfile ? query.refetch : advice.refetch}
          empty={t("recommendationRules.personalStates.no_matches")}
        >
          {needsReview && (
            <RecommendationAnswerConfirmation onConfirmed={() => void query.refetch()} />
          )}
          {needsAnswers && (
            <>
              <p className="text-muted mb-2">
                {t("recommendationRules.personalStates.insufficient_information")}
              </p>
              <Link className="btn btn-soft-primary btn-sm" to="/profile#patient-health">
                {t("recommendationRules.editAnswers")}
              </Link>
            </>
          )}
        </ArticleSlider>
      )}
    </>
  );
}

function AssignedArticles({ language }: { readonly language: Language }) {
  const { t } = useTranslation();
  const { labelQuery } = useArticleAudience();
  const query = usePatientArticlesQuery(
    { language, ...labelQuery, assigned: "1", per_page: 6 },
    { refetchOnMountOrArgChange: true, refetchOnFocus: true },
  );
  const items = query.currentData?.items;
  if (query.isError || !items?.length) return null;

  return (
    <ArticleSlider
      title={t("articleAssignments.fromDoctors")}
      archive={patientArticleArchive({ assigned: "1" })}
      items={items}
      loading={query.isFetching}
      error={false}
      retry={query.refetch}
    />
  );
}

function CategoryArticles({
  category,
  language,
}: {
  readonly category: { id: string; label: string };
  readonly language: Language;
}) {
  const { labelQuery } = useArticleAudience();
  const query = usePatientArticlesQuery(
    { language, ...labelQuery, category_id: category.id, page: 1, per_page: 6 },
    { refetchOnMountOrArgChange: true },
  );
  const items = query.currentData?.items ?? [];
  if (!query.isFetching && !query.isError && items.length === 0) return null;

  return (
    <ArticleSlider
      title={category.label}
      archive={patientArticleArchive({ category_id: category.id })}
      items={items.slice(0, 6)}
      loading={query.isFetching}
      error={query.isError}
      retry={query.refetch}
    />
  );
}

const CATEGORY_BATCH_SIZE = 6;

function RegularCategories({ language,source }: { readonly language: Language; source?: ArticleSource }) {
  const { t } = useTranslation();
  const [limit, setLimit] = useState(CATEGORY_BATCH_SIZE);
  const { enabled, labelQuery } = useArticleAudience();
  const query = usePatientArticleCategoriesQuery(enabled || source ? { language, ...labelQuery, ...(source?{source}:{}) } : language, { refetchOnMountOrArgChange: true });
  const categories = query.currentData ?? [];
  if (query.isError) {
    return (
      <Card>
        <CardBody>
          <p role="alert">{t("patientArticles.unavailable")}</p>
          <button
            type="button"
            className="btn btn-soft-primary"
            onClick={() => void query.refetch()}
          >
            {t("adminReservations.refresh")}
          </button>
        </CardBody>
      </Card>
    );
  }
  if (query.isFetching && !query.currentData)
    return <output>{t("adminReservations.loading")}</output>;
  return (
    <>
      {categories.slice(0, limit).map((category) => (
        <CategoryArticles key={category.id} category={category} language={language} />
      ))}
      {categories.length > limit && (
        <button
          type="button"
          className="btn btn-soft-primary mb-3"
          onClick={() => setLimit((previous) => previous + CATEGORY_BATCH_SIZE)}
        >
          {t("patientArticles.moreCategories")}
        </button>
      )}
    </>
  );
}

function HospitalLatest({language,source,title}:{language:Language;source:ArticleSource;title:string}) {
  const {labelQuery}=useArticleAudience();
  const {t}=useTranslation();
  const query=usePatientArticlesQuery({language,...labelQuery,source,per_page:6},{refetchOnMountOrArgChange:true});
  return <ArticleSlider title={title} archive={patientArticleArchive({source})}
    items={query.currentData?.items??[]} loading={query.isFetching} error={query.isError} retry={query.refetch} footer={query.currentData?.centralAvailable===false?<p role="alert">{t("patientArticles.centralUnavailable")}</p>:undefined}/>;
}
export default function PatientArticleSliders({
  advice,
  showPersonalReading,
}: {
  readonly advice: AssessmentAdviceRead;
  readonly showPersonalReading: boolean;
}) {
  const { language } = useArticleAudience();
  const { sharedCatalogMode } = useSiteAppearance();
  const {t}=useTranslation();
  return (
    <div key={language}>
      <ArticleAudienceSelector />
      <SavedArticles language={language} />
      <AssignedArticles language={language} />
      {showPersonalReading && <PersonalReading language={language} advice={advice} />}
      {sharedCatalogMode === "separate" ? <>
        <section aria-label={t("patientArticles.hospitalCatalog")}><h2 className="h5">{t("patientArticles.hospitalCatalog")}</h2>
          <HospitalLatest language={language} source="local" title={t("patientArticles.hospitalCatalog")}/>
          <RegularCategories language={language} source="local"/>
        </section>
        <section aria-label={t("patientArticles.centralCatalog")}><h2 className="h5">{t("patientArticles.centralCatalog")}</h2>
          <RegularCategories language={language} source="central"/>
        </section>
      </> : <>
        {sharedCatalogMode==="combined" && <HospitalLatest language={language} source="combined" title={t("patientArticles.combinedCatalog")}/>}
        <RegularCategories language={language} />
      </>}
    </div>
  );
}
