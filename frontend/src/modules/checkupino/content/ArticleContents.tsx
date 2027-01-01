import { normalizeProductLocale } from "../preferences/localization";
import { useTranslation } from "react-i18next";
import type { ArticleHeading } from "./articleHeadings";
import { articleDirection, type ArticleLanguage } from "./audience";
import { articleAudienceViewEnabled } from "../patientArticles/audienceView";
import "./ArticleContents.css";

export function ArticleContents({
  headings,
  language,
}: {
  readonly headings: readonly ArticleHeading[];
  readonly language: ArticleLanguage;
}) {
  const { t, i18n } = useTranslation();
  if (!headings.length) return null;
  const labelLanguage = articleAudienceViewEnabled()
    ? normalizeProductLocale(i18n.resolvedLanguage)
    : language;
  const label = t("patientArticles.contents", { lng: labelLanguage });
  return (
    <nav
      className="article-contents border rounded p-3 mb-4"
      lang={language}
      dir={articleDirection(language)}
      aria-label={label}
    >
      <details>
        <summary className="fw-semibold" lang={labelLanguage} dir={articleDirection(labelLanguage)}>
          {label}
        </summary>
        <ul className="list-unstyled mt-2 mb-0">
          {headings.map(({ id, title, level }) => (
            <li key={id} data-level={level}>
              <a href={"#" + id}>{title}</a>
            </li>
          ))}
        </ul>
      </details>
    </nav>
  );
}
