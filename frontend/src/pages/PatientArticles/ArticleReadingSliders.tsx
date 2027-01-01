import type { ArticleLanguage } from "../../modules/checkupino/content/audience";
import { useArticleAudience } from "../../modules/checkupino/patientArticles/audienceView";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { SwiperSlide } from "swiper/react";
import { A11y, Navigation } from "swiper/modules";
import Swiper from "../../Components/Common/DirectionalSwiper";
import type {
  PatientArticle,
  PatientArticleDetail,
} from "../../modules/checkupino/patientArticles/api";
import { usePersonalSuggestionsQuery } from "../../modules/checkupino/recommendations/api";
import { useShellAuth } from "../../Layouts/ShellAuthContext";
import { ArticleCard } from "./index";
import "swiper/css";

function ReadingSlider({
  title,
  items,
  articlePath,
}: {
  title: string;
  items: readonly PatientArticle[];
  articlePath: (id: string) => string;
}) {
  const { t, i18n } = useTranslation();
  const navigationId = useId();
  const previousId = `${navigationId}-previous`;
  const nextId = `${navigationId}-next`;
  const rtl = i18n.dir() === "rtl";
  const previousLabel = t("patientArticles.previous");
  const nextLabel = t("patientArticles.next");
  if (items.length === 0) return null;

  return (
    <section className="mt-4 mb-4" aria-label={title}>
      <div
        className="d-flex align-items-center justify-content-between gap-2 mb-3"
        dir={rtl ? "rtl" : "ltr"}
      >
        <h2 className="h5 mb-0">{title}</h2>
        {/* The panel stylesheet mirrors these icons in Farsi. */}
        <div className="d-flex flex-shrink-0 gap-2">
          <button
            type="button"
            className="btn btn-soft-primary btn-icon btn-sm"
            id={previousId}
            aria-label={previousLabel}
          >
            <i className="ri-arrow-left-s-line" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-soft-primary btn-icon btn-sm"
            id={nextId}
            aria-label={nextLabel}
          >
            <i className="ri-arrow-right-s-line" aria-hidden="true" />
          </button>
        </div>
      </div>
      <Swiper
        modules={[A11y, Navigation]}
        a11y={{ prevSlideMessage: previousLabel, nextSlideMessage: nextLabel }}
        navigation={{
          prevEl: `[id="${previousId}"]`,
          nextEl: `[id="${nextId}"]`,
          lockClass: "d-none",
        }}
        watchOverflow
        slidesPerView={1.5}
        spaceBetween={16}
        breakpoints={{ 768: { slidesPerView: 3.5 }, 1200: { slidesPerView: 5 } }}
      >
        {items.map((article) => (
          <SwiperSlide key={article.id} className="h-auto">
            <ArticleCard
              article={article}
              to={articlePath(article.id)}
              showTerms={false}
              coverSizes="(min-width: 1200px) 20vw, (min-width: 768px) 29vw, 67vw"
            />
          </SwiperSlide>
        ))}
      </Swiper>
    </section>
  );
}

export default function ArticleReadingSliders({
  article,
  language,
  articlePath,
}: {
  article: PatientArticleDetail;
  language: ArticleLanguage;
  articlePath: (id: string) => string;
}) {
  const { t } = useTranslation();
  const { labelQuery } = useArticleAudience();
  const { userProfile } = useShellAuth();
  const patientMode =
    userProfile?.roles.includes("patient") === true &&
    !userProfile.roles.some((role) => role === "admin" || role === "root-admin");
  const categoryId = article.related?.category_id ?? undefined;
  const suggestions = usePersonalSuggestionsQuery(
    { articleId: article.id, categoryId, language, ...labelQuery },
    {
      skip: !categoryId || !patientMode,
      refetchOnMountOrArgChange: true,
      refetchOnFocus: true,
      pollingInterval: 60000,
      skipPollingIfUnfocused: true,
    },
  );
  const matched =
    patientMode &&
    categoryId &&
    !suggestions.isError &&
    suggestions.currentData?.state === "matched"
      ? suggestions.currentData.items.map(({ article }) => article)
      : [];

  return (
    <>
      <ReadingSlider
        title={t("recommendationRules.forYou")}
        items={matched}
        articlePath={articlePath}
      />
      <ReadingSlider
        title={t("patientArticles.related")}
        items={article.related?.items ?? []}
        articlePath={articlePath}
      />
    </>
  );
}
