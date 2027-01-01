import { useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { isArticleLanguage } from "../../modules/checkupino/content/audience";
import { useArticleAudience } from "../../modules/checkupino/patientArticles/audienceView";

export default function ArticleAudienceSelector({
  onChange,
}: { readonly onChange?: () => void } = {}) {
  const { t } = useTranslation();
  const { enabled, panelLanguageOnly, language, setLanguage, languages } = useArticleAudience();
  const id = useId();
  const previous = useRef(language);
  useEffect(() => {
    const changed = previous.current !== language;
    previous.current = language;
    if (panelLanguageOnly && changed) onChange?.();
  }, [language, panelLanguageOnly, onChange]);
  if (!enabled || panelLanguageOnly) return null;
  return (
    <div className="d-flex align-items-center gap-2 flex-wrap mb-3" data-article-audience-view>
      <label className="form-label mb-0" htmlFor={id}>
        {t("patientArticles.audience")}
      </label>
      <select
        id={id}
        className="form-select form-select-sm w-auto"
        value={language}
        onChange={(event) => {
          if (isArticleLanguage(event.target.value)) {
            setLanguage(event.target.value);
            onChange?.();
          }
        }}
      >
        {languages.map((value) => (
          <option key={value} value={value}>
            {t(`patientArticles.language.${value}`)}
          </option>
        ))}
      </select>
    </div>
  );
}
